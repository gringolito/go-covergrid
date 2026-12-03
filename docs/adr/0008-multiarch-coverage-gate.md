# Run the coverage gate from upstream's multi-arch image

The upstream `vladopajic/go-test-coverage` Docker action points at
`ghcr.io/vladopajic/go-test-coverage`, which publishes a single `linux/amd64` manifest. Because
GitHub Actions pre-pulls every `using: docker` step during job setup, embedding that action in
`action.yml` stops `go-covergrid` from running on `linux/arm64` runners such as `ubuntu-24.04-arm`
and `ubuntu-26.04-arm`.

Since `v2.23.1`, upstream also publishes a multi-platform OCI index at
`ghcr.io/vladopajic/go-test-coverage-multiarch` containing both `linux/amd64` and `linux/arm64`
manifests.

## Decision

**Run `go-test-coverage-multiarch` through `scripts/run-gate.sh`.** The script invokes `docker run`
against an immutable tag and `sha256:` digest, mounts the working tree, the `go-covergrid` work
directory, and `GITHUB_OUTPUT`, and passes the same `INPUT_*` variables to `/docker-entrypoint.sh`.

## Considered Options

- **Embed `vladopajic/go-test-coverage/action/source`.** That variant runs `go run` on the host,
  which forces consumers to have Go matching upstream's `go.mod` version (`1.27`) on `PATH` and
  egress to `proxy.golang.org`, and compiles upstream's dependencies on a cold cache.
- **Download prebuilt release tarballs.** Upstream releases carry no checksum file, so verification
  would rely on hand-maintained hashes per architecture.
- **Keep `uses: vladopajic/go-test-coverage` behind an `if: runner.arch == 'X64'` guard.** GitHub
  Actions pre-pulls Docker actions during job setup before evaluating step conditions, so ARM64
  jobs still fail at startup.

## Consequences

- Consumer requirements stay unchanged: Linux runners (now `amd64` or `arm64`) with Docker, access
  to `ghcr.io`, and `node` on `PATH`.
- GHES instances no longer need to sync `vladopajic/go-test-coverage`.
- The gate image pin lives in `scripts/run-gate.sh` rather than `action.yml`, so Dependabot's
  `github-actions` group no longer bumps it automatically. Once upstream promotes multi-arch to the
  main `vladopajic/go-test-coverage` action, this wrapper can return to a pinned `uses:` step.
