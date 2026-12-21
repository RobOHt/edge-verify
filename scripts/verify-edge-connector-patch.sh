#!/usr/bin/env bash
# Rollback-contract verification for Instalily/edge-connector@93e1056:
#   Gate 1 (do-nothing = 0): both regression tests fail behaviorally on unpatched upstream
#   Gate 2 (oracle = 1): after applying 02-failover-and-dial-budget-fix.patch,
#                        gofmt, go vet ./..., and go test -race ./... all pass.
set -euo pipefail

REPO_ROOT="${REPO_ROOT:-$(cd "$(dirname "$0")/.." && pwd)}"
WORK_DIR="${TMPDIR:-/tmp}/edge-connector-verify"
PINNED_SHA="93e10560aef164926a3c8a1fe0f29584d7e9072e"

rm -rf "$WORK_DIR"
git clone https://github.com/Instalily/edge-connector.git "$WORK_DIR"
cd "$WORK_DIR"
git checkout "$PINNED_SHA"

echo "=== Gate 1: Apply regression tests only (expect behavioral FAIL on upstream 93e1056) ==="
git apply "$REPO_ROOT/patches/edge-connector/01-regression-tests.patch"

set +e
go test -v -count=1 -run TestHubFailoverOnBusyConnector ./internal/e2e
G1_FAILOVER=$?
go test -v -count=1 -run TestResolveRespectsDialTimeout ./internal/connector
G1_TIMEOUT=$?
set -e

if [ "$G1_FAILOVER" -eq 0 ] || [ "$G1_TIMEOUT" -eq 0 ]; then
  echo "ERROR: Expected both regression tests to fail on unpatched upstream 93e1056"
  exit 1
fi
echo "Gate 1 confirmed: do-nothing baseline fails behaviorally (exit codes: $G1_FAILOVER, $G1_TIMEOUT)."

echo "=== Gate 2: Apply surgical fix patch (expect gofmt, go vet, and go test -race ./... PASS) ==="
git apply "$REPO_ROOT/patches/edge-connector/02-failover-and-dial-budget-fix.patch"

UNFMT="$(gofmt -l .)"
if [ -n "$UNFMT" ]; then
  echo "ERROR: gofmt check failed on: $UNFMT"
  gofmt -d .
  exit 1
fi

go vet ./...
go test -v -race -count=1 -run TestHubFailoverOnBusyConnector ./internal/e2e
go test -v -race -count=1 -run TestResolveRespectsDialTimeout ./internal/connector
go test -race ./...

echo "Gate 2 confirmed: gofmt, go vet, and full go test -race ./... passed."
