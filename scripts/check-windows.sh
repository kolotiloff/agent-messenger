#!/usr/bin/env bash
# Windows runtime checks (no real models). Runs on a Windows runner under
# Git Bash. The packages and tests listed here must pass on Windows; the rest
# of the suite still relies on POSIX shell fake CLIs and is run separately
# for information only (see .github/workflows/checks.yml).
set -euo pipefail

go_bin="${GO_BIN:-go}"
"$go_bin" version
"$go_bin" vet ./...
# The complete core suite can exceed ten minutes on a hosted runner
# because each SQLite fixture flushes its own database.
"$go_bin" test -count=1 -timeout=15m \
  ./internal/platform ./internal/control ./internal/core ./internal/broker \
  ./internal/localui ./internal/mcp ./internal/adapters ./internal/diagnostics ./internal/selfupdate
"$go_bin" test -count=1 -timeout=10m ./internal/supervisor \
  -run 'TestTask|TestCancelStopsARunningTask|TestRestartInterruptsARunningTask|TestCoordinatorStartsATask|TestTasksNeed|TestConnectCoordinator'
"$go_bin" test -count=1 -timeout=5m ./cmd/messenger \
  -run 'TestWindows|TestWindowFile|TestWindowOpener|TestOpen|TestInstallPrefix'
