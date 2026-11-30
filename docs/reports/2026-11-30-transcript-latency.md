# T-156 / T-406 — Delivery, coordinator wake and transcript latency

## Scope and outcome

The comparison starts at main `79d646486691e1590b063b9df5a96fd31494f105`, which already includes post-commit dispatch/outbox wakeups, broker inbox notification and immediate first-text flush. The branch incorporates the slow-connection read fix from `8f128c2`. The installed Mac shell identified itself as 1.0.18 (226). Measurements use isolated stores, test workers and a local TLS broker on macOS arm64. A separate read-only WAN probe of the installed client's broker is recorded below.

A task has three distinct milestones. The broker has accepted an operation, the receiving client has committed its effect, and the executor has verified a terminal outcome. A pending or interrupted execution keeps its existing evidence requirements. Reconnecting a transcript reader only retries a read. A user retry of a shared note uses its original durable operation ID.

## Measured routes

Times below are milliseconds, shown as median / p95 (nearest rank). The first four routes used a matched test driver on the two source trees, with a foreground coordinator attached to the client's control socket. The turn fixture runs a fake worker, asks one question and answers it in the same conversation. Its endpoints include the verified result becoming visible to the coordinator. Network and store observations end before browser rendering. All spans use one machine's clock. The 30-second recovery ticker in the two-client delivery fixture stays out of its normal delivery path.

| Route and endpoints | Samples per version | Base | Branch |
| --- | ---: | ---: | ---: |
| New task submitted → coordinator receives worker question | 20 | 319.4 / 324.5 | 113.2 / 127.4 |
| Answer submitted → coordinator receives verified report | 20 | 303.8 / 306.7 | 95.7 / 114.5 |
| Start of executor finish transaction → originating client's task shows done | 20 | 12 / 12 | 12 / 13 |
| Worker appends fragment → originating client's feed contains it | 40 | 27 / 27 | 27 / 27 |
| Archived single local run, 10,000 rows, full feed → indexed last page | 20 | 10.83 / 11.40 | 0.38 / 0.56 |
| Archived single local run, 100,000 rows, full feed → indexed last page | 20 | 103.49 / 115.88 | 0.35 / 0.50 |
| Open an active remote task from its origin's local mirror, about 30 entries | 40 | 0.38 / 0.53 | 0.41 / 0.68 |
| First online PC3 page from PC2 through a separate broker | 40 | 4.48 / 5.84 | 5.35 / 6.79 |
| Previous online PC3 page on the same route | 40 | 3.44 / 4.05 | 3.94 / 4.77 |

The measurable turn gains in this fixture are 65% and 68% at the median. Executor acknowledgement was 11 / 12 ms on both revisions. Report observation samples the store every 10 ms and the fragment observer every 25 ms. Sub-interval improvements cannot be inferred from those figures. The online PC3 read now includes stable identities and a durable cache write. Its first small page got slightly slower. Offline reopening and recovery after a timeout are separate gains. All sampled routes completed without a missing expected result.

The archive comparison calls both the existing full-feed reader and the indexed reader on the same populated database. A 100-row history took 0.28 / 0.53 ms full and 0.34 / 0.44 ms paged. First indexed reads of 10,000 and 100,000 rows took 0.47 and 0.64 ms, respectively. Previous-page p95 was 0.50 and 0.39 ms. These are stress histories populated directly in SQLite. The production writer has separate per-run allowances for text/tools, preview fragments and activity (400 local visible items and 200 forwarded per run). A stored history cannot recreate provider activity discarded by those limits. A separate 10,000-item / 100-note merge probe reduced median CPU time from about 29 ms to 0.36 ms and allocations from about 158 MB to 3.1 MB per operation.

A separate window probe measured the interval from a click to the first animation frame where the last message intersected the visible transcript viewport. It used the real window assets, mock HTTP responses, 24 short messages and a controlled 100 ms remote delay. On 20 reopens, Chromium went from 106.9 / 107.8 ms to 15.4 / 15.8 ms and WebKit from 114 / 115 ms to 14 / 15 ms. The branch fixture supplies a previously saved local page. A new reader with an empty cache must still wait for the source.

## Read, cache and event contracts

- PC2 serves the committed public conversation in its own database, including the mirror of a remote task. PC3 requests the origin's verified public page through the broker. Opening an archive never launches a worker CLI. Tool internals, private attachment bytes and post-report activity stay out of the shared page.
- Page cursors validate a numbered boundary with a prefix hash. Durable event identity supplies a message ID, while the revision describes its current public contents. Replacing preview text with the verified report preserves the logical message. A stale boundary asks the reader to reopen the tail. Disjoint tails show a gap, preserve the loaded prefix and allow paging backwards until the two sides meet.
- The PC3 background client stores the page and durable inbox cursor in the same machine-database transaction. The window can draw the local snapshot, then verify freshness at the source. Previously opened compatible chats keep a read-only catalog entry and a pinned tail snapshot after publication ages out. Up to 512 additional pages share a disk budget. Deep offline scrolling is limited to the pages still on this device. First open on a new reader needs a reachable source.
- After reconnection the client checks retained access with the source. A confirmed withdrawal or membership revocation forgets the corresponding catalog and pages. A timeout keeps the cached copy. A source verifies membership, publication or a prior reader grant, and current task visibility. Retention does not grant the ability to write to a chat after publication expires.
- Identical local window watches share one mailbox exchange. Each subscriber can cancel independently. The source registers for changes before checking the revision. Source work has eight total slots and at most two per reader. Mailbox reads have a 15 s budget, page sends have up to 5 s of the remaining budget, the local HTTP proxy has 18 s, and the browser uses 20 s. On compatible brokers the recipient uses the broker-measured queue age and its own elapsed time. The remaining read budget includes a one-second allowance. A quiet source watch expires after four seconds and is renewed. Old clients and sources use the existing reads.
- Source history reads run outside the mailbox consumer. The sender reads its inbox between batches of eight outgoing messages, retaining the single durable cursor and per-recipient order. A coordinator waiting for an event subscribes before querying the durable project cursor. A fallback poll covers older clients and independent writers.
- Local archives without separate owner notes seek by run ordinal and journal sequence. Pages can span continuations, including their input, held reports and terminal events. Old single-run and projection boundaries remain readable. Archives with separate notes, remote mirrors and first shared snapshots use the canonical merge and cache versioned pages for finished tasks. Cold reads of these larger mixed archives still scale with the size of the history. The UI loads older pages on demand. A single oversized local item can exceed the normal page target.

## Network route and follow-up measurements

A read-only probe used the installed member's normal pinned TLS client for 20 sequential authenticated GETs to the same broker on each VPN route. Every response matched the expected broker and member. Nearest-rank figures include opening a fresh connection and decoding the small response. Route A took 799 ms median and 3,740 ms p95. After switching to route B the same operation took 311 ms median and 1,245 ms p95 (61% and 67% lower). On route B the median TCP connect, TLS handshake and request-written to first-response-byte intervals were 148, 72 and 67 ms. The component medians are separate distributions. These short sequential samples include changing network load.

In a second route B probe a persistent client enabled HTTP connection reuse. The deployed server closed the connections, and the transport reported zero reused connections in 20 successes. The median request-written to first-byte interval was 62 ms. No production tasks, worker sessions or mailbox reads were involved. These figures measure one client and one broker. End-to-end delivery and provider startup still require their own timestamps.

A compatible broker can now include its first unread batch in the held watch response. A receiving client can commit that batch immediately and then exchange acknowledgements. This removes a separate mailbox fetch before processing on the idle path. Readiness-only brokers and brokers without watches retain their existing read path. The deployed broker and clients have not been changed by the measurement.

A separate two-client fixture held regular rounds for 30 seconds and added 150 ms solely to the remote inbox fetch. With the executor already waiting, task submission through executor acknowledgement went from 165 to 12 ms median (ten runs per revision). The new receive loop runs its post-commit acknowledgement in the waiting goroutine, leaving outbound text free to flush. Two fragments per run reached the origin in 27 ms median on both revisions (28 vs 29 ms p95). Verified terminal status reached the originating store in 12 ms median in both cases. This controlled delay isolates the eliminated request and does not predict deployed WAN delivery time.

With 100 synthetic journal rows per continuation and no separate owner notes, the first local archive page after dropping the read projection took 22.89 ms median at 10,000 rows and 210.37 ms at 100,000 on the previous branch head. It took 0.47 and 0.64 ms respectively with the indexed multi-run reader. At 100,000 rows median allocations per open fell from 385.47 MB to 0.17 MB (five opens per case, SQLite file already populated, OS file cache warm). The page-walk regression compares full item values, including large inputs, large dispositions, failure details, an empty run and a held report, with the canonical feed.

## Other timing experiments

A 100-request pinned TLS 1.3 loopback HTTP probe used 100 connections with fresh handshakes (median / p95 1.14 / 1.30 ms) and one with reuse (0.06 / 0.10 ms). This probe uses a test HTTP server and measures the transport only. Kotel's public listener counts each open socket against finite slots. Keep the existing socket policy pending a WAN test with slow clients, revocation and slot pressure.

The shared-chat render probe constructed 24, 120 and 480 short Markdown messages, mounted the real message components and forced layout. With 20 repetitions, initial render + layout p95 was 3.1, 11.3 and 38.4 ms in Chromium and 3, 11 and 41 ms in WebKit. Markdown alone at 24 messages was at or below 1 ms p95 in both engines. Limit initial work to a page and reuse unchanged message elements. A second probe built Markdown with emphasis and fenced code. For 1,920 messages over ten renders, full reconstruction and layout took a median 131 ms in Chromium and 160 ms in WebKit. Appending one message to the existing elements took 2.6 and 2 ms respectively and preserved the first message node. At 24 messages the respective initial medians were 1.6 and 2 ms. This probe does not measure native window presentation, images or a model's first token.

The three worker fixtures also recorded entry into the fake CLI, MCP initialization and the return of its first successful `read_task` (20 runs per adapter). Median entry-to-initialization was 12.1 ms for Claude, 12.0 ms for Codex and 13.0 ms for Cursor. Median initialization-to-read was 21.8–21.9 ms on each fixture. The fixture itself waits 20 ms between early attempts before session binding. These figures exercise the integration paths and do not estimate upstream provider latency.

In a fault-injection run, a SQLite trigger rejected the reader's page insert. On both layouts the transaction left both the cache and mailbox cursor untouched. Retrying the same delivery succeeded, then reopening the database and replaying its sequence preserved the original page. In a second fixture the broker was offline before the first send, then restarted after accepting the retry. Restarting sender and reader, resending the same operation and losing the first read acknowledgement yielded one sequence with one payload. Both experiments passed twice.

## Implementation and acceptance checklist

| Item | Evidence or remaining acceptance |
| --- | --- |
| K1. Starting version | Main, related timeout fix and installed shell identified. An injected initial timeout stranded the base window for the fixture's 9 s observation window. Physical client and VPS versions still need collecting for a live comparison. |
| K2. Route timings | Matched fake-worker, network and store figures above. Add production RTT, synchronized trace uncertainty, first visible frame and first provider event on an isolated physical network. |
| K3. Recovery | Automatic bounded retry, reconnect/visibility wake, stale response rejection, cached offline display and previous-page recovery. The two browser engines exercise failed reads and an explicitly retried note. |
| K4. Time budgets | Layered deadlines, slow TLS page replies, broker-relative age under a three-hour clock offset, asymmetric simulated request delays and occupied source slots are covered. Physical WAN and broker saturation remain open. |
| K5. Identity | Public IDs/revisions, backwards-compatible prefix cursors, provisional → verified replacement. The live suffix fixture checks identity. |
| K6. Bounded SQL | Direct local single- and multi-run tail and previous page, filtered shared reads, indexed finished-page caches. Large cold mixed histories and oversized local rows require further work. The continuation stress test measured cumulative allocated bytes per cold open. See the source measurements below for the effect of idle preparation. |
| K7. History gaps | Browser fixture covers a disjoint tail and two bridge pages, keeps the earlier DOM node and checks for duplicate messages. Store tests walk a complete archive and reject stale boundaries. |
| K8. Local cache | Both database layouts, durable inbox acknowledgement, reopened database, legacy source, identity change, hide and revoke. The retained tail survives the 512-page eviction threshold. |
| K9. Rendering | Timings above. Browser fixtures exercise stable reading position, reuse, disclosure, switching and split panes. A deep 1,920-message Markdown append is measured below the route table. Image-heavy local transcripts and native keyboard/search acceptance remain. |
| K10. Watches | Held read wakes on commit, identical readers share a request, closing one preserves the other. Requests and idle slots are bounded. |
| K11. Dispatch | Existing post-commit notifications in window/CLI/MCP, incoming traffic, startup recovery and immediate first text. The delivery fixture parks regular exchanges for 30 s. |
| K12. Coordinator | Indexed project cursor and supervisor wake; the real local control socket is present in the timing fixture. Independent writers retain periodic recovery. |
| K13. Queue contention | Inbox work between outgoing batches, bounded background history workers, exact prefix receipts and per-recipient order. Incoming items still commit while an overload reply is stalled. Deployed VPS saturation remains unmeasured. |
| K14. First activity | Logs first processed public event/store time and first save failure. First text flush and verified report reconciliation covered. All three providers still need matched real first-visible-event traces. |
| K15. Network choices | Pinned TLS comparison above. Live cold-connection samples and an inline mailbox batch with readiness-only and polling fallback are documented above. Reconnection only acknowledges durable data. |
| K16. CLI startup | Codex initialization, thread start/resume, first public event and verified finish have separate timing points. Fake-worker turns measured. Obtain comparable real process/first task read/first public event traces before changing process reuse or initial input. |
| K17. Durability | Existing replay, broker, queue, SQLite and run verification suites plus transactional page/cursor and reopened cache checks. An injected SQLite failure and restarts of all three mailbox services passed as described above. Physical power-loss tests remain open. |
| K18. Three clients | PC3 reads after PC1's network loop stops. A separate local broker revokes the reader and its background client drops its saved copy. This was tested on both database layouts. |
| K19. Old publications | Explicit owner decision in D-316. The catalog outlives the recent list for previously admitted readers. Other readers cannot open old unpublished chats. Large catalog pagination remains a scaling item. |
| K20. Delivery | Review branch, source report and isolated checks. An isolated mixed-binary rollback preserved pending mail. Signed artifacts, physical mixed-version acceptance and rollout remain open. |

## Remote CLI replies through a separate broker

The origin and executor were independent TLS members of a third broker on one Mac. The origin submitted a remote task through its normal durable queue. The executor launched a test process through the production Codex or Cursor adapter. It emitted 16 distinct public text items and used the worker tool to submit its report. The origin observed its own committed feed every 10 ms. A successful turn required all 16 items in order plus the expected verified report. Each HTTP request arriving during the turn incurred an artificial 80 ms handler delay. This models the cost of serial round trips. It does not simulate a provider or the TCP/TLS setup time of a WAN.

| Time from submission, median of three turns per adapter and version | Earlier sender (`386cad2`) | Batched sender |
| --- | ---: | ---: |
| Codex worker entry | 150 ms | 145 ms |
| Codex first text at origin | 421 ms | 334 ms |
| Codex verified completion at origin | 1,986 ms | 672 ms |
| Cursor worker entry | 129 ms | 125 ms |
| Cursor first text at origin | 422 ms | 336 ms |
| Cursor verified completion at origin | 1,823 ms | 582 ms |

The earlier sender made 21 send requests for Codex and 20 for Cursor. Both used five after batching. Each item still has its own operation ID, broker sequence and receiving transaction. Solo items leave immediately. For this burst, first text arrived about 20% sooner and the terminal result about 66–68% sooner. These samples cannot establish a change in provider startup or the time to the first native window frame.

A simulated Claude worker also passed successful, failed and cancelled turns, asymmetric delay and the legacy broker. No real provider sessions took part. The delayed route also delivered a failed turn and an explicit network cancellation on each adapter, preserving all 16 ordered fragments. With 300 ms added to inbox requests, both turns completed in about 1.31 s. With watch and batch endpoints disabled before clients connected, an old-style polling route took about 3 s to enter the worker and 5 s to show completion. Lost batch receipts, a partial quota rejection, sender revocation and a stalled overload notification have separate regression tests. The overload fixture advances the durable cursor across 25 requests while the first busy reply is still blocked.

A separate loopback smoke test built the broker and client code from main `79d6464` and the branch. An old broker accepted a new sender and old reader. After upgrade an old sender reached a new reader. Two queued operations survived a rollback of the broker binary using the same database. Resending their original IDs and resuming from the previous reader cursor returned them once in order. These were source-built executables and isolated memberships.

Run `TMPDIR=/tmp KOTEL_REMOTE_TIMING=1 go test ./internal/supervisor -run '^TestRemoteWorkerTiming$' -count=3 -v` on macOS. Set `KOTEL_REMOTE_SCENARIO` to `failed`, `cancelled`, `asymmetric` or `legacy` for the alternate cases. The Go test executable supplies the worker and uses an isolated registry.

### Source time for mixed archives

The source prepares up to four versioned public pages, and local merged pages where needed, for one recently published finished conversation in an idle publication round. Normal access checks run on every shared read. Preparing a page grants no reader access. This also avoids repeatedly encoding the newest pages when a reader asks for an older boundary. The retained catalog now filters hidden and mirrored tasks in SQL in one pass over candidate keys.

| 100,000 synthetic rows across continuations with an owner note, median of five opens | Earlier cold | Current cold | Current prepared |
| --- | ---: | ---: | ---: |
| Source opens its local archive | 220.52 ms | 123.66 ms | 0.52 ms |
| Source serves the first public page | 304.98 ms | 276.50 ms | 0.25 ms |

These timings cover source database and page generation with warm filesystem caches. First contact from PC3 adds request delivery, response delivery and rendering. A large mixed history can still require a full canonical scan when the requested page is absent. One large local item can exceed the page byte target. Catalog pagination and physical timing of the first visible frame remain open.

## Repeat and deploy

Run `bash scripts/check.sh`, `bash scripts/check-builds.sh`, the shared-chat, update-watch, chat-work, switch, task-panes and stability window fixtures with each browser engine, and `KOTEL_HISTORY_SCALE=1 go test ./internal/core -run TestArchivedTranscriptScale -count=1 -v`. Focused network coverage includes `TestTaskTravelsBetweenComputers`, `TestSharedChatAcrossThreeClients`, `TestFullMailboxDoesNotHoldBackOthers` and `TestSharedChatReplyFromSlowBrokerConnection`.

For a physical run, use an independent broker/membership, new worker sessions and separate data directories. Capture send, source commit, mailbox receipt, recipient commit, first observable provider event, coordinator wake and first window frame. Repeat success, cancellation, failure, source offline, reader offline and authenticated revocation. Compare identical endpoints with comparable network load. Roll out the broker with inbox-watch support first, then the task origin/executor and finally the observer windows. Release acceptance needs the actual signed client/broker versions and one tested rollback to the prior binaries.
