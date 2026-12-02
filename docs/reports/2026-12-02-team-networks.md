# Issue #323 — Team assignment and gateway departure acceptance

The pilot ran on macOS arm64 with two independent department servers on loopback. Each had its own database, broker, enrollment, checkout and local settings. Department A hosted the TLS gateway and department B offered its server computer. All runs used a fake executable. No model service was called.

## What ran

| Check | Observed outcome |
| --- | --- |
| Create and join | A created a team in the embedded window. B joined through A's invitation. Both displayed membership and connection state. B selected A as the permitted source and Game as the permitted project. |
| Desktop window content | Chromium and WebKit opened the embedded assets against running supervisors. The composer listed local computers, Team, the network name, then its offered computer with a 24 CSS pixel inset. The sidebar showed the same inset and a plain network heading. B approved the request with settings closed. A's conversation displayed the revision and report. |
| Coordinator assignment | A's project coordinator used its existing MCP connection to list the offered executor, start the task and wait for its report. The worker in B read the fixture revision in B's local checkout. The sender received the original task ID and one report. |
| Executor role | Task text requested coordinator privileges. The worker tried to call the coordinator's assignment tool and received an unknown-tool error. A request to attach a local file to the report was refused before reading the path. A frame with an explicit role field, an administrative command and an incompatible protocol version were refused. The team credential could not use ordinary device endpoints. |
| Consent and reservations | Under Ask, B recorded an approval request and created no launch intent until approval. A local task already using the checkout caused B to refuse a team assignment. When the team reservation came first, a later local task stayed queued. Removing permission between admission and dispatch prevented the worker process from starting. |
| Destination restart | A database fault interrupted admission after the task and intent committed but before the final admission receipt. A fresh destination supervisor reopened its databases, kept its membership and recovered exactly one intent. |
| Lost acknowledgement and gateway interruption | The same start was delivered twice while its sender retained the pending operation. After admission the gateway stopped. B executed once while disconnected and retained the outcome. Reopening the gateway on its persisted database, submitting the same report twice and reconnecting returned one report. Repeating the coordinator operation returned the same task ID. |
| Questions and cancellation | The fake worker asked a question, A's coordinator answered it, and the resumed worker returned the answer in its report. A cancellation requested while disconnected stayed pending until B confirmed it before admission. |

The backend scenario passed in both the single-database and per-project layouts. The full `scripts/check.sh` run passed on macOS arm64 with Go 1.22.2, including vet and the race suite. `scripts/check-builds.sh` compiled the binaries and tests for macOS arm64, macOS amd64, Linux amd64 and Windows amd64. The UI walkthrough used the approved [settings and sidebar screenshots](../mockups/team-walkthrough) for comparison. The new source and project fields capture the actual receiving grant.

## Creator departure on three networks

A created the team, and B and C joined over pinned loopback TLS. Each network had its own broker, project database and checkout. B allowed C to use its Game project and C independently allowed B. The removed disband action is rejected for the creator and a regular member.

- A chose Leave with a B-to-C assignment already in the gateway and its acknowledgement missing at B. The test restarted A mid-transfer, checked that an ordinary member could neither download the mailbox nor complete the transfer, and let the handoff finish. The new gateway recognized the previously recorded operation.
- The test stopped A's server, reopened both remaining servers from disk, and submitted a new task in each direction. Each source coordinator received one report for its original task ID. The three assignments, including the earlier pending one, launched three restricted fake workers. Both the source record and execution record appeared in their respective local project histories. The old invitation and departed member credential were refused by the successor.
- Chromium and WebKit exercised Leave as the sole membership action and verified both remaining networks stayed joined. The supervisor test also checked that individual departures close the gateway only after the last member leaves. The window used the standard settings popovers and matched network label color and font weight to the sidebar. On an active assignment, the window test switched through all four sidebar groups, returned to each and collapsed and reopened the project folder. At 1040 and 840 CSS pixels wide, the list edge, width and first icon column stayed fixed. Task titles aligned with their parent labels, with a 24 px indent for the additional level.

The sidebar fixture distinguishes the network Art from its executor Render Mac. It creates a Game assignment to Art and a Studio task on the local Workstation. The sidebar keeps Team and its Art and Build network headings across all four modes. In project-first modes the Art assignment appears inside Art’s Game folder, and the Studio task stays in the local Studio folder. The same task IDs are checked across modes and with an explicit project filter.

The gateway must remain reachable until the remaining members learn the successor's address and the successor has committed the mailbox. A temporarily offline member delays this planned transfer. The pinned address of the successor must be reachable from the other networks. Abrupt loss of the sole gateway before transfer is outside this scenario.

## Reproduce with fixtures

Use the repository's supported Go toolchain. For the focused macOS checks, create a durable fixture directory first.

```sh
mkdir -p "$HOME/AgentMessengerTest"
run_dir=$(mktemp -d "$HOME/AgentMessengerTest/team-323.XXXXXX")
TMPDIR="$run_dir" go test -count=1 -ldflags=-linkmode=external -run '^TestTeam' ./internal/broker ./internal/supervisor
go build -ldflags=-linkmode=external -o "$run_dir/kotel" ./cmd/messenger
go test -c -ldflags=-linkmode=external -o "$run_dir/worker" ./internal/supervisor
codesign -f -s - "$run_dir/kotel"
codesign -f -s - "$run_dir/worker"
export KOTEL_TEST_BINARY="$run_dir/kotel" KOTEL_TEAM_WORKER="$run_dir/worker"
BROWSER_ENGINE=chromium node scripts/check-team-window.cjs
BROWSER_ENGINE=webkit node scripts/check-team-window.cjs
```

The window test requires Playwright with the selected browser installed. Set `PLAYWRIGHT_MODULE` to its module path if it is outside Node's normal search path. The test starts isolated background processes and stores its fixture homes under `~/AgentMessengerTest`.

## Remaining acceptance

- The pilot offers one computer per network, the department server host, with one source/project grant. Offering paired computers and managing several grants belong to the next stage.
- The verified worker boundary covers the executor MCP receipt and restricted Claude task profile. The test executable itself reads the fixture file. A real coding provider with filesystem and shell tools requires its own isolation and acceptance run in a dedicated checkout.
- Physical network deployment and installed desktop shell acceptance still need independent runs. The deterministic restart tests reopen the gateway and destination databases on one Mac.
