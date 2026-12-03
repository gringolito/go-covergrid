'use strict'

// `docker` is replaced with a shim on PATH that records the arguments and environment it
// received, matching test/publish-image.test.js. Real container execution is verified against
// ghcr.io/vladopajic/go-test-coverage-multiarch on both amd64 and arm64 (ADR-0008).

const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')

const execFileAsync = promisify(execFile)
const SCRIPT = path.join(__dirname, '..', 'scripts', 'run-gate.sh')

async function run({ exit = 0, env = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gridmap-gate-'))
  const workDir = path.join(dir, 'work')
  const workspaceDir = path.join(dir, 'workspace')
  const outputFile = path.join(dir, 'github_output')
  const argLog = path.join(dir, 'docker-args')
  const envLog = path.join(dir, 'docker-env')
  fs.mkdirSync(workDir)
  fs.mkdirSync(workspaceDir)
  const realWorkspaceDir = fs.realpathSync(workspaceDir)
  fs.writeFileSync(outputFile, '')

  fs.writeFileSync(
    path.join(dir, 'docker'),
    [
      '#!/usr/bin/env bash',
      `printf '%s\\n' "$@" >"${argLog}"`,
      `env >"${envLog}"`,
      `exit ${exit}`,
      '',
    ].join('\n'),
    { mode: 0o755 },
  )

  const baseEnv = {
    ...process.env,
    PATH: `${dir}${path.delimiter}${process.env.PATH}`,
    GITHUB_OUTPUT: outputFile,
    GATE_WORK_DIR: workDir,
    INPUT_CONFIG: './.testcoverage.yml',
    INPUT_PROFILE: 'cover.out',
    INPUT_BREAKDOWN_FILE_NAME: path.join(workDir, 'coverage-breakdown.txt'),
    INPUT_DIFF_BASE_BREAKDOWN_FILE_NAME: path.join(workDir, 'baseline', 'coverage-breakdown.txt'),
    INPUT_DIFF_THRESHOLD: '-1.0',
    ...env,
  }
  for (const [k, v] of Object.entries(baseEnv)) {
    if (v === undefined) delete baseEnv[k]
  }

  try {
    let status = 0
    try {
      await execFileAsync('bash', [SCRIPT], {
        cwd: workspaceDir,
        env: baseEnv,
        encoding: 'utf8',
      })
    } catch (err) {
      status = err.code
    }
    const args = fs.existsSync(argLog) ? fs.readFileSync(argLog, 'utf8').trimEnd().split('\n') : []
    const recordedEnv = fs.existsSync(envLog) ? fs.readFileSync(envLog, 'utf8') : ''
    return { status, args, recordedEnv, workDir, workspaceDir: realWorkspaceDir, outputFile }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

test('the gate script is executable shell pinned to a multi-arch digest', () => {
  const text = fs.readFileSync(SCRIPT, 'utf8')
  assert.strictEqual(text.split('\n')[0], '#!/usr/bin/env bash')
  assert.match(
    text,
    /GATE_IMAGE='ghcr\.io\/vladopajic\/go-test-coverage-multiarch:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}'/,
  )
})

test('it mounts workspace, work directory, and GITHUB_OUTPUT and forwards INPUT_* variables', async () => {
  const res = await run()
  assert.strictEqual(res.status, 0)

  assert.strictEqual(res.args[0], 'run')
  assert.ok(res.args.includes('--rm'))
  assert.ok(res.args.includes('--workdir'))
  assert.ok(res.args.includes('/github/workspace'))

  const mountIndex = (spec) => {
    for (let i = 0; i < res.args.length - 1; i++) {
      if (res.args[i] === '-v' && res.args[i + 1] === spec) return i
    }
    return -1
  }

  assert.notStrictEqual(mountIndex(`${res.workspaceDir}:/github/workspace`), -1)
  assert.notStrictEqual(mountIndex(`${res.workDir}:${res.workDir}`), -1)
  assert.notStrictEqual(mountIndex(`${res.outputFile}:/github/file_commands/set_output`), -1)

  for (const name of [
    'GITHUB_OUTPUT=/github/file_commands/set_output',
    'INPUT_CONFIG',
    'INPUT_PROFILE',
    'INPUT_BREAKDOWN_FILE_NAME',
    'INPUT_DIFF_BASE_BREAKDOWN_FILE_NAME',
    'INPUT_DIFF_THRESHOLD',
  ]) {
    const found = res.args.some((a, i) => a === '-e' && res.args[i + 1] === name)
    assert.ok(found, `missing -e ${name}`)
  }

  const image = res.args[res.args.length - 1]
  assert.match(image, /^ghcr\.io\/vladopajic\/go-test-coverage-multiarch:v\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/)
})

test('it supplies a temporary GITHUB_OUTPUT file when the environment variable is unset', async () => {
  const res = await run({ env: { GITHUB_OUTPUT: undefined } })
  assert.strictEqual(res.status, 0)
  const outputMount = res.args.find((a, i) => i > 0 && res.args[i - 1] === '-v' && a.endsWith(':/github/file_commands/set_output'))
  assert.ok(outputMount, 'expected a fallback mount for GITHUB_OUTPUT')
  const hostPath = outputMount.slice(0, outputMount.indexOf(':'))
  assert.ok(!fs.existsSync(hostPath), 'temporary GITHUB_OUTPUT file should be cleaned up on exit')
})

test('it propagates a non-zero exit code when the coverage gate fails', async () => {
  const res = await run({ exit: 1 })
  assert.strictEqual(res.status, 1)
})
