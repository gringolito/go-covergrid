#!/usr/bin/env bash
# Runs the embedded go-test-coverage gate with upstream's multi-arch image so
# the action works on both linux/amd64 and linux/arm64 runners (ADR-0008).

set -euo pipefail

GATE_IMAGE='ghcr.io/vladopajic/go-test-coverage-multiarch:v2.23.1@sha256:29fe740be6908cff5d5671f6d2fb182cbdee44dfa1579e9ebeefb3be1e46deef'

workspace="${PWD}"
work_dir="${GATE_WORK_DIR:-}"

tmp_output=''
cleanup() {
  if [[ -n "$tmp_output" ]]; then
    rm -f "$tmp_output"
  fi
}
trap cleanup EXIT

if [[ -n "${GITHUB_OUTPUT:-}" ]]; then
  output_file="$GITHUB_OUTPUT"
  : >>"$output_file"
else
  tmp_output="$(mktemp)"
  output_file="$tmp_output"
fi

args=(
  run --rm
  --user "$(id -u):$(id -g)"
  --workdir /github/workspace
  -v "${workspace}:/github/workspace"
  -v "${output_file}:/github/file_commands/set_output"
  -e GITHUB_OUTPUT=/github/file_commands/set_output
  -e INPUT_CONFIG
  -e INPUT_PROFILE
  -e INPUT_BREAKDOWN_FILE_NAME
  -e INPUT_DIFF_BASE_BREAKDOWN_FILE_NAME
  -e INPUT_DIFF_THRESHOLD
)

if [[ -n "$work_dir" ]]; then
  args+=(-v "${work_dir}:${work_dir}")
fi

args+=("$GATE_IMAGE")

docker "${args[@]}"
