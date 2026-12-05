# Work log

One entry per work session, newest first. Write what was done, which tool did it, the PR, and anything the next session must know. Keep entries to a few lines; details belong in PRs and reports.

## 2026-12-05 — T-440 — Retire proven stale task reservations

Codex added a startup check that matches ordinary task reservations to recorded runs and checks the worker's process evidence. The macOS race fixture confirms explicit continuation in both storage layouts. Linux and Windows amd64 and arm64 binaries compile. Same-boot Windows jobs with uncertain identity are retained. Acceptance on the affected laptops is pending.

[PR #361](https://github.com/kolotiloff/kotel/pull/361) shipped in [Kotel 1.0.31, build 260](https://github.com/kolotiloff/kotel/releases/tag/v1.0.31) at `5f86c9ff24c65997951bb049486e1e591736fec2`. The [release workflow](https://github.com/kolotiloff/kotel/actions/runs/47508105827) passed signed upgrades from 1.0.30 and checked the public update channel on all five targets.

## 2026-12-04 — T-438 — Edit the network name from any paired computer

Codex cancelled the first 1.0.29 build before publication to include paired network rename in the same release. The server owns the displayed label and compares the previous name before saving. The Team window preserves the current edit during status refreshes.

## 2026-12-04 — T-439 — Restore team invitation submission

Codex reproduced the disabled Connect button by making a paired desktop's team-status read report a problem. The form now sends one authenticated enrollment request on submission and retains the invitation if the server reports an error. Chromium and WebKit verified enrollment in the isolated three-network fixture.

[PR #359](https://github.com/kolotiloff/kotel/pull/359) shipped in Kotel 1.0.30 (build 259). All five signed installation jobs passed in the [release workflow](https://github.com/kolotiloff/kotel/actions/runs/47407753164). GitHub rate-limited the workflow's post-publication request. The same public-channel script then passed locally for all five targets.

## 2026-12-04 — T-437 — Disconnect a network from its team

Codex added departure from a paired desktop through its authenticated network server. The Team panel uses the shared confirmation with Cancel on the left and Disconnect on the right. The test fixture exercises leaving, cancelling, rejoining, and transferring the original gateway from a paired desktop. Team-wide policy selection now works before the first roster refresh after enrollment.

## 2026-12-04 — T-436 — Correct overlapping command statuses

Codex verified that a long command remained open while later commands completed. Each single-command group retains the command name as later commands start and finish. The timer measures elapsed time within its own group. A synthetic regression exercises two overlapping groups, both completion orders through the existing fixtures, and the final removal of the timer.

## 2026-12-04 — T-434 / T-435 — Prepare Kotel 1.0.27

Codex integrated PRs #351 and #352 and preserved both sets of task and decision records. The task-pane fixture measures the expanded panel and its workspace in the same layout frame after the expansion state is visible. The Release Kotel workflow verifies signed updates before publishing.

## 2026-12-04 — T-435 — Show the network name on paired computers

Codex restored the Network name field in Team settings on paired computers. The authenticated host response supplies the same label used in team offers. Chromium and WebKit verified the default host name before enrollment and custom names after host-side renames.

## 2026-12-03 — T-434 — Align missing file paths

Codex moved the unavailable-file explanation to the row tooltip and left the path in muted type. Long paths start with an aligned ellipsis and retain the filename when space permits. The context menu still copies the complete path. The task-pane fixture passed in Chromium and WebKit.

## 2026-12-03 — T-427 / T-431 — Refresh live roster update actions

Integrated PRs #343 and #347. Vosk Small and Large use a comma between the language and model description in Russian and English. The dictation roster keeps a persistent download status, the agent download glyph, a delete action in the same slot, and a Current model selector above the roster. Names and descriptions share the first line. Speech voices share the same rows and download actions. Both lists show Not downloaded, progress or Downloaded on the second line. Downloaded voices can be sampled without changing the saved choice. The sample icon sits before the size and trailing transfer action. The animated download arrow becomes a neutral cancel icon on hover and keyboard focus. The closed folder uses one continuous outline. Expanding adds a raised front flap while keeping the complete outline, baseline and drawing bounds. Only the button that started a voice sample shows the filled stop icon. The gear menu checks the local installation. My Network checks the published Kotel version for the whole roster with one button and offers individual updates and one confirmed batch for all eligible computers. Opening the roster displays the sidebar snapshot immediately. The network check is visible only for a reachable membership or a running network host with an advertised address. Dismissing the result preserves the settings position and focus. The composer controls, folder activity and the file viewer’s Reveal in Folder action reuse the closed outline. The geometry fixture switches between Whisper and Vosk at 1100, 600 and 390 px. Update controls carry the version or cancellation target used by their click handler. Chromium and WebKit passed the open-roster release and request replacement cases and the notification animation check. The browser fixtures separate sidebar focus restoration from pointer hover and wait for the verified conversation after its state badge changes. The Windows stress fixture exposed a transient missing-file result during replacement. The Windows durable-file helpers now share a named mutex for each destination. A child-process regression covers lock timeout, preservation of the staged file and successful replacement after release. Increased the Windows job time budget after its informational step exhausted the job limit on both PRs.

## 2026-12-03 — T-432 — Match the Team connection label

Codex updated the paired Team status label to show Connected in green, with the original timestamp. The browser fixture checks the label, shared green status class and date. Attached to PR #347 at the owner's request.

## 2026-12-03 — T-431 — Keep computer table rows static

My Network and Team omit full-row hover and focus highlights. The per-computer update arrow retains its own feedback.

## 2026-12-03 — T-431 — Align the computer tables and keep individual updates

My Network and Team align their outer columns with the card heading and leave more space between Version and Status. My Network uses the per-computer update action. The combined network update dialog is retired.

## 2026-12-03 — T-431 — Hide tracks for unknown limits

The limits popover shows only the missing-data label for an unknown limit. Reported windows retain their tracks, including when the app is waiting for a fresh measurement.

## 2026-12-03 — T-431 — Balance the computer table spacing

Both computer rosters use the standard horizontal card inset and compact vertical spacing. Chromium and WebKit measured the space above the title, between the title and columns, and below the last computer at 1100 and 600 px.

## 2026-12-03 — T-431 — Match the network and team computer tables

Codex applied the shared computer table to Team, kept its network groups, and added compatible build reporting to team presence. My Network has its own heading and a symmetric circular-arrow release check. Team rows are read-only. Both tables mark an unavailable version Unknown.

## 2026-12-03 — T-431 — Remove the duplicate roster menu

Codex removed the computer context menu and its row tab stop from My Network in PR #347. The roster update button remains available to the mouse and keyboard, and the sidebar retains its computer menu.

## 2026-12-03 — T-431 — Bring network updates into the computer roster

Codex added installed builds and connection status to the computer table in My Network. Individual updates reuse the download and progress icons. The card header opens the existing network update review, which moved from General in PR #347. The current page polls network status and installed versions every five seconds while visible.

## 2026-12-03 — T-431 — Show time remaining before a limit reset

Codex updated the limits popover to show compact relative reset times and label the used percentage. The computer cards use their tinted surface and inset provider separators. The plan label uses one space after the comma. My Network identifies the local or paired server by appending its role and uses green and muted text for online and offline status labels. Its computer rows highlight like the sidebar and open the shared version and update menu.

## 2026-12-03 — T-431 — Filter the agent limits by sign-in

Codex reused the local CLI diagnostics and added recent sign-in confirmation to paired presence, with a compatibility fallback for older brokers. The popover hides paused agents and agents without a positive status check, and asks for an updated measurement after a reset. A read-only check on the Mac confirmed that the installed Grok Build launcher is signed in and supplies no quota in its status or account information. Chromium and WebKit passed the limits and project-split scenarios. Go fixtures verified authentication expiry and profile matching, installer launcher repair, and old broker fallback.

## 2026-12-03 — T-428 — Keep chat activity on one line

Codex made action, group and live activity captions fit the chat width with an ellipsis and full text in the shared tooltip. Chromium and WebKit verified long searches, running commands and disclosure behavior at both preview widths.

## 2026-12-03 — T-430 — Identify Grok Build and follow its installed launcher

Codex added coordinator-facing names, a compatible Grok Build tool argument and repair of saved installer paths at launch. macOS regression fixtures exercised a removed release, a queued task, custom paths and repeated requests through both provider IDs. A built coordinator reported the installed command’s version through the new alias. Linux and Windows amd64 command builds also passed.

## 2026-12-03 — T-427 — Animate the download arrow into its tray

Codex reused the existing download artwork for the active update indicator. Chromium and WebKit fixtures verified downward motion, the stationary tray, reduced motion and cancellation. A preview with fictional data displayed the sidebar footer and notification at 1100 and 600 px in both themes.

## 2026-12-03 — T-426 — Wake coordinators on project events

Codex integrated T-425 and the paired team setup changes, added owner-scoped watches, connected Codex queue delivery, and updated the coordinator skill for native completion notifications. The local Codex fixture finished its first turn, ignored a second project's event, and completed a second turn in the original thread on its own project report. The test used a local model fixture. Two fresh real-model chats also ended their turns and read the expected synthetic worker report. Grok Build used a shell output notification. Antigravity CLI 1.5.23 used command completion and requested permission for the event read. A foreign-project report produced no acknowledgement in either chat. Existing project sessions continued running.

## 2026-12-03 — T-429 — Restore network-wide Team permissions

Codex restored the three admission modes in the Team settings of paired computers. The receiving host validates the team member, the requested checkout and the grant revision. A single setting applies to all current and future checked-out projects. Older grants keep their scope until explicitly expanded. Chromium and WebKit exercised a paired desktop changing allow, deny and ask. The server reflected each change. The owner-approved assignment ran once with a fake worker. The coordinator fixture exercised team-wide admission and stale-edit rejection in split storage.

## 2026-12-03 — T-425 — Clarify Antigravity coordinator waiting

Codex updated the MCP guidance to prefer the current waiting mode over handoff instructions about background watches or timers. The protocol fixture now verifies Antigravity and agy at initialization and in task and wait replies. [PR #340](https://github.com/kolotiloff/kotel/pull/340).

## 2026-12-03 — T-425 — Separate Antigravity MCP connections by project

Codex made Antigravity registration use a stable name derived from the project key. Existing coordinator registrations keep their names and permissions. Fixtures cover two projects, existing entries and project-specific removal. The installed app was left running with its existing connections.

## 2026-12-03 — Issue #323 — Set up a team from a paired computer

Codex added authenticated create, join and status requests to the department server. Chromium and WebKit created a team from one paired desktop and joined it from another department's desktop. The same fixture then assigned a task, returned its report and transferred the gateway. Broker checks covered simultaneous creation, restart, revoked access and the update message for an older host.

## 2026-12-03 — T-421 — Publish Kotel 1.0.23

[Build 252](https://github.com/kolotiloff/kotel/releases/tag/v1.0.23) published from [PR #338](https://github.com/kolotiloff/kotel/pull/338). The [signed release run](https://github.com/kolotiloff/kotel/actions/runs/47091411741) verified upgrades from build 251 on macOS arm64, Windows x64 and ARM64, and Linux x64 and ARM64. The public channel check passed in GitHub Actions after retrying an API rate limit, and passed independently from the Mac. The merged tree passed the full local checks and its Chromium and WebKit team and dictation fixtures.

## 2026-12-03 — T-421 — Integrate Kotel 1.0.23

Combined PRs #335, #336 and #337 for signed build 252. Preserved the separate team and dictation decisions and reconciled the shared handoff and log sections.

## 2026-12-03 — T-424 — Add Vosk to macOS dictation

[PR #337](https://github.com/kolotiloff/kotel/pull/337) passed the browser settings and composer flows on Chromium and WebKit. On Apple Silicon, an isolated Swift harness installed Vosk Small from the official URL and Vosk Large from a loopback copy of the official archive. Both produced the Russian fixture transcript through the capture-to-result code after a process restart. The fixture replaced the microphone input only. Removing the large model cleared selection. The Intel helper recognized the same fixture with Vosk Small under Rosetta. The arm64 package passed signature and archive verification. Whisper Tiny installed from its existing URL and transcribed after restart. The Go race suite passed on arm64, and cross-builds passed for both Mac targets, Linux amd64 and Windows amd64.

## 2026-12-03 — T-025 — Refresh coordinator guidance

Updated the coordinator skill, MCP initialization and tool descriptions, and the task model reference. External coordinators and opted-in Kotel chats share guidance on executor environments, Team discovery and receiving-network admission. Verified both MCP handshakes and the two-network approval, refusal, and report path with fake executors on macOS. The skill validator passed.

## 2026-12-03 — Issue #323 — Show team invitations on one line

Codex made the gateway invitation and the connection field single-line controls in [PR #335](https://github.com/kolotiloff/kotel/pull/335). Long links use an ellipsis, and copying and joining still use the complete invitation.

The same controls display long device invitations in My network, both in the invitation dialog and in the connection field. The short local code keeps its existing presentation. Chromium and WebKit verified the ellipsis, copying the full code, and successful device enrollment.

## 2026-12-02 — Issue #323 — Simplify team creation

Codex simplified team creation to a single name field with a neutral hint and the network name input width. Gateway immediately shows the reusable invitation with the local server's advertised address. Chromium and WebKit verified the server requirement, field width, invitation copying, and two networks joining with the same link. The team race tests passed. See D-352.

## 2026-12-02 — T-358 / T-421 — Publish Kotel 1.0.22 and refresh the GitHub overview

Codex merged the three PRs through [#333](https://github.com/kolotiloff/kotel/pull/333). The [release run](https://github.com/kolotiloff/kotel/actions/runs/46978270331) verified signed upgrades from 1.0.21 on five native targets and published build 251. Independent downloads verified all five installer checksums. The previous Mac updater found and fetched the release, and its Sparkle appcast served the expected signed archive. The README and first steps now show the current window, archive, team permissions, statistics and setup with fictional data. Cross-network and real-provider acceptance of the team pilot remains open.

## 2026-12-02 — T-421 — Integrate team networks and archive paging for 1.0.22

Combined the three reviewed PR heads and kept their decision records, assigning D-351 to archive list paging. Both archive fixtures and the three-network team fixture passed on Chromium and WebKit. The shared-chat language check opens a fresh window so WebKit can finish outstanding requests in the original one. The split-pane fixture reads the sent tile dimensions and object-fit from the same mounted image across background refreshes. Both fixtures passed in both engines.

## 2026-12-02 — T-395 — Keep archive task rows mounted during paging

Codex reproduced full row replacement and confirmed that a successful page could insert every returned row above the viewport. Show More now preserves the existing rows, gives the chat activity mark balanced footer spacing, and appends the next batch under the current rows. Chromium and WebKit verified footer geometry, stable row spacing, reading position, equal completion times, explicit retry, and paging after a filter with identical results. A read-only WebKit check against the local desktop binary received ten tasks per project and verified that the first new row was visible. The owner accepted the signed arm64 preview `b6c6ce067caa084c898e596ced29d0e86c814daf` with T-413.

## 2026-12-02 — T-413 — Open the archive-scroll preview on macOS

Codex built the arm64 Kotel 1.0.21 local preview at build 250 from [PR #331](https://github.com/kolotiloff/kotel/pull/331), source `be02ced4fd227263b03eae8071e70728aad0d49c`. The archive checksum, ad hoc app signature and embedded source revision passed verification. The preview opened alongside the installed app, connected to its background client, and served the checked app.js to the local window. Archive scrolling in the native window remains for the owner to accept.

## 2026-12-02 — T-413 — Continue past invisible archive pages

Codex reproduced a short local archive that flashed the history mark and stayed fixed because earlier pages contained only events hidden by the transcript renderer. The same upward gesture now reads until the viewport has earlier content to scroll into, preserving the visible reply. The focused fixture failed with the old window assets and passed in Chromium and WebKit with the fix. Installed-window acceptance is pending.

## 2026-12-02 — Issue #323 — Repair team delivery and settings after release audit

Codex fixed destination retention, delivery past a departed recipient, team access and attachment controls, model/name validation, English team labels and manual invitation copying in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Browser checks cover permission withdrawal and restoration during composition, shared tooltip behavior and tabbed settings alignment. The Windows standalone removal script compares resolved launchers before removing the installation. Hosted Windows verified standalone removal. Font and notification selectors retain the standard width with concise closed captions, full tooltips and full menu labels, and Windows readers confirm a missing directory entry during file replacement before reporting absence. The update feed publishes its signed metadata with the platform write-through replacement so Windows can complete the download. Live independent-network and signed-update acceptance remain open.

## 2026-12-02 — Issue #323 — Standardize team settings and keep a single Leave action

Codex reused the standard settings select for team policy, source network and project in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Network names match the muted sidebar labels. The UI and server expose Leave as the only way to end membership. The gateway handoff keeps the other networks enrolled.

## 2026-12-02 — Issue #323 — Group projects inside each team network

Codex kept the Team and network headings in every sidebar grouping in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Project-first modes put team folders below their network heading, and local folders remain separate. A tracked team assignment keeps its network section even if its executor is missing from the current roster.

## 2026-12-02 — Issue #323 — Preserve executor network labels in project grouping

Codex removed the extra computer roster from project-first grouping after the owner reviewed the local build. Team task rows or computer subgroups identify the network and executor inside the project folder. The test uses different network and computer names and compares the same local and team task IDs across all four modes.

## 2026-12-02 — Issue #323 — Keep the computer roster visible in project grouping

Codex restored the local and team computer roster below the project folders in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Project filters still control the folders and their tasks. The window fixture now has two source projects so the all-projects and filtered views can be exercised together.

## 2026-12-02 — Issue #323 — Transfer the team gateway on departure

Codex separated Leave team from Disband team in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Three independent hosts verified a durable mailbox handoff, two-way assignments with the original gateway stopped, and a finished task in each participant's local project history. The project-first sidebar now groups team tasks with local tasks. [Verification and limits](reports/2026-12-02-team-networks.md).

## 2026-12-02 — Issue #323 — Run a task between two department networks

Codex connected the approved settings and computer pickers to a TLS gateway and destination-owned permissions in [PR #330](https://github.com/kolotiloff/kotel/pull/330). Two department servers with a fake executor verified approval, role restrictions, checkout contention, question and answer, confirmed cancellation and recovery of the original report after a gateway restart. Both storage layouts and the live window were exercised. [Results and remaining acceptance](reports/2026-12-02-team-networks.md).

## 2026-12-02 — Issue #323 — Group team computers in the composer mockup

Chromium verified the order of the network groups and the 24 px inset shared with the sidebar. The walkthrough screenshot was refreshed. The repository check remains blocked by the missing Go executable.

## 2026-12-01 — T-421 — Release Kotel 1.0.21

The owner accepted the local build and authorized publication. Codex merged [PR #328](https://github.com/kolotiloff/kotel/pull/328), verified its source tree against the reviewed package and started the [signed release workflow](https://github.com/kolotiloff/kotel/actions/runs/46733367978) for version 1.0.21, build 250. The Windows native Codex uninstall fixture reported the same directory-retention failure on the PR, on retry, and on the already published 1.0.20 source. The retry also failed the Windows concurrent file replacement test. The Codex uninstall and platform file replacement code are unchanged. GitHub cancelled the first signing and macOS signed update jobs before hosted runners acquired them, citing macOS arm64 capacity. Codex retried those jobs on the same revision and reused the signed draft. The release workflow passed all five signed updates from 1.0.20 and published the same assets as [stable Kotel 1.0.21](https://github.com/kolotiloff/kotel/releases/tag/v1.0.21), then verified the public updater channel on all five targets.

## 2026-12-01 — T-416 — Keep task tooltips visible during background refresh

The tooltip used to clear the native title attribute while hovered. The next sidebar refresh compared that row against an unchanged task with its title still present and replaced the hovered row. Sidebar and archive rows now supply the full title as a stable data attribute. The browser regression crosses both task lines and checks that a refresh preserves the hovered row.

## 2026-12-01 — T-372 T-423 — Distinguish opening actions and list all Antigravity choices

Codex put the three opening actions below the task operations and a divider. Open alongside creates a column and Open in a window provides the separate chat window. The Antigravity settings picker includes 20 options from CLI 1.5.21 and labels its enablement limit. The roster no longer repeats the switch instruction.

## 2026-12-01 — T-372 — Open a single task in a separate window

Codex changed Open alongside to open one chat in a separate window and preserve the main window’s tabs. The menu omits both opening actions for open chats and restores them after closing a separate window. Chromium, WebKit, and an AppKit window connected to a fictional local client verified the three-task scenario.

## 2026-12-01 — T-372 — Show the new chat at submission

Codex kept the composer on screen and displayed the outgoing message before the start reply. A refusal removes the pending bubble and displays the original draft and attachments. A later Codex spot check recorded two queued notes on one follow-up run from the installed 1.0.20 client with no explicit send-now delivery. The notes had been pending for almost nine and three seconds. The window now reads the conversation immediately after a reply is acknowledged. The queue fixture holds the background watch open while the first three submissions complete.

## 2026-12-01 — T-372 T-417 — Show the first message, advance the queue one turn at a time, and distinguish tabs from splits

Codex used the acknowledged task to render the first message while fetching the transcript. A new tab takes over the focused slot in a split and alongside adds a column. The menu hides both actions for open tasks. Automatic continuations take one pending note per run and report its delivery to the paired origin.

## 2026-12-01 — T-387 T-423 — Clarify agent setup and model search

Codex separated terminal installation evidence from background registration. A missing registration reply no longer hides a validated executable and its controls. The agent settings explain how to find a CLI after interruption. Antigravity uses dedicated terminal sign-in and account recognition by listing models without a prompt. The installed CLI returned a model listing with the owner's existing sign-in and an explicit sign-in requirement in an isolated profile. Model search offers known IDs and previously enabled selections, with a compact empty state. The running background process reported version 1.0.20.

## 2026-12-01 — T-416 T-422 — Simplify task tooltips and open Projects first

Codex moved the task hint to the whole sidebar or archive card and used the saved title as its content. The program settings menu activates Projects each time. Browser fixtures exercise both task lines, local and shared archives, and reopening settings after visiting another section.

## 2026-12-01 — T-417 — Use the closed folder under the reply field

Codex reused the collapsed sidebar project glyph in the reply footer. The queue fixture checked the same SVG paths, size and stroke across both sidebar states, in light and dark Chromium and WebKit.

## 2026-12-01 — T-417 T-421 T-422 T-423 — Integrate the next local Mac review

Codex combined the four PRs opened after 1.0.20 and reconciled the Projects page and Antigravity filters in the same window. The combined project fixture expects Antigravity in the agent roster. Owner acceptance precedes publication.

## 2026-12-01 — T-417 — Give the message queue its own panel

Codex moved the queue into a separate panel above the reply field after owner feedback. The standard reply surface keeps its own border and radius. The queue panel aligns to it and uses the same 4 px gap as adjacent sidebar task rows. The header joins the count and timing with a comma and starts the timing phrase in lowercase. The header matches the sidebar agent and time at 12 px. The header, message previews and the bottom edge use matching vertical spacing. Codex matched the toolbar and composer action spacing to the sidebar footer and reused the sidebar route icons in the composer. Chromium and WebKit verified both themes, the task-row gap, disclosure alignment, shared compact icon spacing and the unchanged field geometry.

## 2026-12-01 — T-417 — Show queued messages above the reply field

Codex moved queued owner notes into a collapsible section of the reply composer. There are no separators between messages. A single rule separates the list from the existing arrow and input. The window reuses recall, deletion and eligible send-now operations. Chromium and WebKit fixtures verified the queue in both themes. A fictional conversation was recorded for review. Installed-client acceptance remains open.

## 2026-12-01 — T-423 — Set the Antigravity worker model defaults

Codex added Neon Medium to the four-model starter list and made it the suggested new-task selection for the agent. Chromium checked the model order and the selected value through the new-task form using fictional discovery data. Focused Go race tests passed. The local environment refused socket binds during the full suite. The owner approved the agent roster preview. [Draft PR #324](https://github.com/kolotiloff/kotel/pull/324) carries the worker integration. Live CLI acceptance is pending.

## 2026-12-01 — T-421 — Publish Kotel 1.0.20

Codex merged PR #320 and used the in-app browser to start the two release workflows on the same source commit. Both signed transitions and their public feeds passed on five targets. The first stable attempt hit a macOS test fixture startup timeout. Re-running the failed jobs on the same commit passed. The separate Ubuntu browser workflow reported timing failures across two runs, while the focused local browser suite passed in Chromium and WebKit. GitHub lists 1.0.20 as latest with all five installers and five update manifests.

## 2026-12-01 — T-422 — Group the Settings navigation

Codex grouped Projects, Agents and Network above an inset divider. General, Dictation, Speech and Notifications are below it. The navigation keeps the same groups when the narrow layout wraps.

The Current project row now has one editable title field with a trailing dropdown button. The field saves on Enter or focus loss, and the dropdown shows the saved title without changing the project key. A short note shows the network project key once.

## 2026-12-01 — T-422 — Choose a project from its settings page

Codex added a project selector and moved it to the first row in the Projects section after reviewing the preview with the owner. The owner chose Current project as the row label. Chromium and WebKit fixtures cover the initial project, switching its settings, and routing Antigravity install and removal to the selected project while keeping the sidebar filter and open conversation. The change is on `codex/t422-project-settings-picker` for separate review. Installed-window acceptance is pending.

## 2026-12-01 — T-336 T-420 T-421 — Prepare the approved release

Codex matched the inline network and project name fields to the shared settings control width and updated the Project fixture for the MCP roster without manual setup. The owner reviewed the resulting screenshots and approved publication. Integration PR #320 combines #316–319. The window fixture scopes the agent icon to its visible roster, reads the computed SVG fill through CSSOM, and checks reply resize at an earlier reading position outside the end-following threshold in both composer heights. The complete Go race checks passed on the integrated source. The installed build 227 window opened after closing the local build 249, which shares its desktop lock. Ten older local review outputs were moved to Trash and the newest review archive was kept.

## 2026-12-01 — T-413 — Preserve reading position when earlier pages arrive

Codex starts an earlier-page request as an upward gesture approaches the top. The pending mark overlays the transcript, ready pages have no dwell time, and a prepend retains the visible position on both long and short pages. Chromium and WebKit passed the archive, shared chat and task-pane fixtures. The local UI race tests passed. The arm64 package from `96139d8bce82106b2a6d08804cef94febb4622fe` passed archive checksum, signature and version checks, and the native window opened with the running client. Physical trackpad acceptance remains open. Git HTTPS lacks push credentials.

## 2026-12-01 — T-413 T-420 — Read history on demand and keep the chat width stable

Codex removed automatic earlier-page reads and the saved-to-fresh double presentation when opening reachable shared archives. Earlier pages load on an upward gesture, including with a short first page. Live replies still update, and a temporarily unavailable shared source can fall back to the saved page. Chat scrollbar space is accounted for before displaying the transcript, and the Project page omits manual MCP commands. Chromium and WebKit verified local and shared archive request counts, chat width through overflow, MCP controls and live updates. Local UI race tests passed. The arm64 window from `eac14ca43e01a9a0d33b282b09b5c445cce48d7b` opened with the existing background client. The archive passed checksum, signature and version checks. Git HTTPS lacks push credentials.

## 2026-12-01 — T-413 — Stabilize archive opens and selection

Codex kept one fixed loading cover from embedded startup until the first transcript was positioned. A shared archive now replaces the visible local chat and clears its own highlight when a local chat takes over. A mismatched first transcript shows Retry in the selected chat. Chromium and WebKit covered delayed frame and feed startup, retry, shared archive selection and pagination. Local UI race tests passed. The project split check still reports the known Server alignment difference. The arm64 review window from `84e6b1f74156a322fbe48262dd0b56b293135c26` opened with the existing background client, and the archive passed checksum, signature and version checks. Git HTTPS lacks push credentials.

## 2026-12-01 — T-413 T-420 — Open chats immediately and simplify MCP status

Codex replaced the outgoing transcript immediately on selection, centered the activity mark while opening a chat, and kept the retry here after a failed first read. An installed Codex MCP registration shows Installed and Remove even when the agent needs project trust. Switch, shared chat, pane, computer and MCP control fixtures passed in Chromium and WebKit. Sidebar checks passed within the project split fixture before its existing Server alignment failure. The local UI race tests passed. The signed arm64 archive from `a42c2316444931d513e7c3b48628744554967eb8` passed checksum and version verification, and the Mac window opened with the running client. Git HTTPS still lacks push credentials.

## 2026-12-01 — T-413 — Keep earlier-page activity visible

Codex handles an upward gesture that reaches the top without a second event there, and keeps the existing activity mark visible for fast previous-page responses. A shared tail with no boundary keeps its retry after refresh. Chromium and WebKit covered both archive routes and the mark on a fast response. The single-wheel regression fails on the pre-fix window and passes in both engines on the new window. The full Go checks passed for the MCP changes, and the local UI race tests passed again with the final history assets. The combined arm64 review archive from `57ede0af7c5d1d127aaea5a6fc837daf753d8277` passed checksum, signature and version checks. Native acceptance and publication await owner review.

## 2026-12-01 — T-412 T-420 — Fix Mac MCP status and support removal

Codex added project-scoped Remove for confirmed Kotel registrations and matched the installed Mac app when a review copy had recorded its executable. Read-only checks recognized the existing Claude Code, Codex, and Grok Build registrations on this Mac. Go race fixtures covered removal for all four providers and HTTP request validation. Chromium and WebKit covered confirmation, cancellation, retry, reinstall, and the General update rows with their heading hidden. The arm64 package from `06d4165507fbdd594acecff089dc2132df4d91ab` passed archive checksum, app signature and version checks. Git HTTPS lacks credentials. Release publication awaits owner review.

## 2026-12-01 — T-420 — Show the Antigravity mark and install captions

Codex updated the MCP action and captions, and used the official one-color Antigravity mark in the roster and task messages. Browser fixtures checked both icon sizes and the install action. Race tests checked local UI and coordinator attribution in local and paired feeds. The rebuilt Mac review source is `132d3b655146288bfd8545f593e916215997c023`. The integration branch remains local because HTTPS Git has no credentials.

## 2026-12-01 — T-387 T-420 — Align the MCP roster and trust icon for Mac review

Codex reused the available-agent roster layout for MCP plugins and centered the standard error notice icon in the project trust row. Chromium and WebKit checked the roster geometry, notice icon, and connection and trust actions. The integration passed `scripts/check.sh`, and the updated embedded interface passed the local UI race tests. Both rebuilt archives passed checksum, signature and revision checks, and the arm64 preview opened alongside the installed app. The review source is `44ce40c3a4b73dfacf5e71f1de426614d7b6f365`.

## 2026-12-01 — T-419 T-420 T-421 — Assemble PRs #316–319 for Mac review

Codex built and checked the arm64 preview and full ZIP from `89eb6e7084aa0d49bbfe726ad55001624d394620`. The preview opened against the installed client. Targeted Go scenarios and six window fixtures passed in Chromium and WebKit. The project-split fixture still reports a server settings alignment mismatch that also reproduces on PR #316. Owner review and publication are pending.

## 2026-12-01 — T-420 — Compact MCP settings and CLI maintenance

Codex reused the agent roster styling for project MCP settings, and aligned native removal with the Grok Build companion commands and Codex standalone layouts. The POSIX fixture tests cover all three CLI removals, cancellation and retained settings. The required Windows job includes native install and uninstall fixtures, with the older Grok Build wrapper covered too. Live provider acceptance remains open. [PR 319](https://github.com/kolotiloff/kotel/pull/319).

## 2026-12-01 — T-420 — Align names and connect Antigravity

Codex updated Kotel documentation and repository links, changed the existing provider label to Grok Build, and added external Antigravity coordinator setup to the Project page. The worker provider ID and commands are unchanged. Focused Go race tests and Chromium and WebKit fixtures passed. The installed `agent --version` still returns the legacy date-based version. Live provider acceptance is pending.

## 2026-12-01 — T-419 — Deliver saved Codex reports while the worker exits

Codex included the worker's saved report text in the existing delayed-exit event after a successful turn. The event reaches the assigning coordinator while the task still holds its locks. Fake-worker and paired-store checks cover delivery, replay and the later verified outcome. Installed Windows acceptance remains open.

## 2026-12-01 — T-421 — Separate Kotel release and build numbers

Prepared the stable version and two-stage signed transition from public build 227 on top of PR #316. Kept the review app's separate bundle identifier. Verified the production signatures for all five targets, both staged native Mac updates, and both installations on Linux ARM64. Added Windows CI coverage for both installation legs with signed test packages. No release was published.

## 2026-12-01 — T-387 — Agent account icons

Codex added matching sign-in and sign-out icons to the local agent roster and restored direct access to agent settings from the gear. Review continues in PR 316.

## 2026-12-01 — T-387 — CLI icons and project trust

Codex moved install and removal to icon buttons on the agent roster. The gear menu gives access to Settings and account actions. The per-agent dialog keeps its configuration controls and the project trust action with a round help mark. Review continues in PR 316.

## 2026-12-01 — T-413 and T-414 — Archive opening and profile action

Codex restored the latest-message position when a local archive pane reopens and when short history fills in the background. Agent settings shows a Separate profile row with a Create button and an explanation. Review continues in PR 316.

## 2026-12-01 — T-412 — Settings row and list dividers

Codex labeled the notification test and removed the trailing divider from network updates. Review continues in PR 316.

## 2026-12-01 — T-387, T-397, T-412 and T-413 — Agent and chat preview

Codex added the CLI version and sign-in action to the local agent roster and applied the same header to downloadable voices. Routine delivery receipts are hidden in chat. Complete live transcripts stay intact on completion, recent local chats retain their position, and an upward wheel input at the archive boundary starts loading immediately. Preview 244 shortens the send stem while keeping the microphone artwork. Review continues in PR 316.

## 2026-11-30 — T-389 — Attachment-only drafts and native picker results

Codex enabled attachment-only submission in the new-task composer and kept the native results tied to the original draft or chat across menu dismissal. The Windows attachment dialog opens with all file types. Review continues in PR 316.

General Settings now has a separate Update card for the local version and network updates.

## 2026-11-30 — T-412 — Uniform Settings selectors and Dictation cards

Codex applied the Notifications selector width across Settings, keeping the content-sized menus. The recognition roster stands on its own, with speech language in the microphone card. Composer icons use the previous contours and stroke in the shared 18 px boxes. Review continues in PR 316.

## 2026-11-30 — T-412 and T-413 — Composer sizes, Settings layout and short archive pages

The preview 236 follow-up redraws the arrow, microphone and attachment plus to fill the same vertical span, including their stroke. General Settings shows the version and network updates as one group and keeps the divider before Sleep. The speech sample uses the chat speaker beside the selected voice. Notification selectors have a common closed width.

The owner chose the tinted roster header for both Agents and the recognition model list. The network message identifies the current server that needs to be disconnected.

Use 18 px for send, microphone and Attach, and retain the established control sizes. Put the Whisper rows in an outlined roster. Keep dropdowns compact without a visible scrollbar, align the sample below the voice selector and use normal-size card titles. Show the archive spinner immediately, recheck short pages after layout and request a fresh shared boundary when a saved tail is incomplete. The preceding local build 235 opened on macOS.

## 2026-11-30 — T-344, T-389, T-397, T-412 and T-413 — Preview acceptance follow-ups

Codex added immediate recall, attachment reads for older installed clients, inline archive loading, an equal-height send glyph, automatic transcription-error dismissal, and reasoning lifecycle detection on streamed activity. Chromium and WebKit fixtures and the focused Go checks passed. Review continues in PR 316.

## 2026-11-30 — T-389, T-413 and T-418 — Sent attachments and chat feedback

Codex displayed outgoing attachment tiles, fitted value dropdowns to their options, surfaced archive loading above the retained pane, and deferred the unpublished warning until verification fails. Chromium and WebKit fixtures passed. Store tests covered attachments on local and remote outgoing messages, including older remote history. The combined preview uses PR 316.

## 2026-11-30 — T-398 — Align the file list disclosure chevron

Codex matched the visible gap between the disclosure label and the chevron in both states in PR 316. The split-pane fixture measures the visible mark relative to each label.

## 2026-11-30 — T-412 — Apply the selected composer icons

Codex applied the selected 20 px microphone and send artwork and the compact filled task stop in PR 316. The composer fixtures check the new geometry and the recording and stop-to-send transitions.

## 2026-11-30 — T-398 — Keep file availability on one line

Codex moved the missing-file caption to the right of the path and updated the wording in PR 316. The split-pane fixture checks the caption alignment, visible file name, full path tooltip and line counts.

## 2026-11-30 — T-412 — Brighten the recording microphone on hover

The enabled recording toggle now uses a slightly stronger blue fill while hovered. Its icon color and dimensions stay stable. The dictation fixture exercises pointer entry and exit in both themes.

## 2026-11-30 — T-372, T-397, T-401, T-412–T-418 — Integrate the next preview

Codex combined the chat and settings changes from PRs 309–315 on top of the Windows caption fix. The candidate also includes equal split caption heights and the live reasoning mark from two local patches. The reasoning presentation uses the same artwork and reduced-motion rule as the chat loading indicator. The split-pane fixture checks that the microphone stays in place while pressed and that sending still submits the transcript once.

## 2026-11-30 — T-372 T-413 T-416 — Integrate window and agent profile follow-ups

Codex combined PRs 308–315, reconciled overlay and pagination changes in the shared chat, and carried forward the local queued-message follow-up and 44 px split pane captions. Combined checks and signed release verification are tracked separately.

## 2026-11-30 — T-062 — Fix the Windows caption inset

Codex removed the native Windows caption style and corrected both forms of the client rectangle calculation. The maximized top inset now uses the border Windows calculated for the same window. The shared title row measures 44 CSS px in Chromium and WebKit fixtures. The Windows Server 2025 WebView2 preview measured zero native top inset in regular and maximized windows. Native Windows and Ubuntu GTK screenshots show the same 44 px title row. [Capture run](https://github.com/kolotiloff/kotel/actions/runs/46496348896).
## 2026-11-30 — T-414 / T-418 — Record chat follow-ups

Codex clarified the task and acceptance criteria for separate default profiles and duplicate questions in the backlog. This was a documentation update.

## 2026-11-30 — T-411 / T-415 / T-417 — Restore existing status presentation

Codex restored the question caption, turn progress appearance, and outcome text to main at the owner's request. No composer notification or delivery mockups were applied. Draft PR 309 retains the microphone, conversation loading, earlier history pagination, and unified hover hints.

## 2026-11-30 — T-413 — Use the activity mark when opening chats

Codex replaced the spinner and visible loading caption with the shared muted activity mark when opening conversations. The accessible status label, shared-chat error and retry, and previous conversation during a slow switch remain available. [Draft PR 309](https://github.com/kolotiloff/kotel/pull/309).

## 2026-11-30 — T-412 / T-413 — Stable composer and history retry

Codex kept the disabled microphone visible while the next conversation loads and restored dictation when a writable composer returns. Retrying an older shared page preserves the reading position through the change from the error row to the loader.

## 2026-11-30 — T-413 / T-415 / T-416 — Activity mark, failures, and tooltips

Codex reused the approved muted activity mark from the earlier preview for older history, first-reply wait, and thinking. The chat now explains an occupied provider session and keeps the raw output in the recorded run. The Statistics tooltip also serves app-authored hints on plain text.

## 2026-11-30 — T-412 / T-413 — Dictation and scrolling history

Codex kept the microphone icon during recording and restored its idle styling immediately on stop. Older history loads after an upward gesture with the application icon inside the thread. Chromium and WebKit checked the composer toggle and both older-history paths. The first-run managed profile default is tracked separately.

## 2026-11-30 — T-411 — Mark the executor's open question

Codex updated the waiting caption and verified the transition after an answer in Chromium and WebKit, in both themes. Read-only investigation found an identical public reply and recorded owner question in the same turn, plus a subsequent provider writer conflict during resume.
## 2026-11-30 — T-413 — Open and page shared archive chats

Codex carried over the activity mark and upward gesture from the chat controls draft. A truncated tail with no preceding key had been mistaken for a suffix of the loaded transcript, leaving its start offset at zero. The window now requires a matching key, and the cache restores a missing cursor from the stored offset and preceding key. Chromium and WebKit covered opening, two anchored prepends, offline and stale retry, and the beginning. Focused Go race tests covered the broker, both SQLite layouts and the HTTP routes. No installed peer or account was used.
## 2026-11-30 — T-401 — Simplify notification settings

Codex gave questions and completions their own sender choices and mapped the previous coordinator reply switch into the completion setting. Chromium and WebKit checked migration and background delivery. The change is on [the T-401 review branch](https://github.com/kolotiloff/kotel/pulls?q=is%3Apr+head%3Acodex%2Ft401-notification-scope).
## 2026-11-30 — T-418 — Match the question caption to the waiting status color

Codex found the earlier color rule in T-411, which was withdrawn from draft PR 309 along with a wording change. The owner chose “Waiting for a reply” in the existing waiting color while the question is open. Chromium and WebKit verified the caption and color against the task row in both themes and checked that the history caption returns after the owner answers. [PR #312](https://github.com/kolotiloff/kotel/pull/312).

## 2026-11-30 — T-418 — Merge an identical owner question in the transcript

Codex reproduced the duplicate with fictional data. The store returned two rows with identical text and the same run number: one from the worker's public output and one from the recorded question after run verification. The chat's feed renderer now keeps the confirmed question. Chromium and WebKit verified the live update, reopening, preservation of a previous run and distinct progress, and submission through the question endpoint. The Go fixture verified the stored rows and accepted an answer. [PR #312](https://github.com/kolotiloff/kotel/pull/312).
## 2026-11-30 — T-414 — Set separate first-install agent defaults

Codex added a first-install marker and routed registration, discovery, login and task launches to the same managed profile. Upgrade tests preserved default and custom paths. Fixture CLIs discovered and resumed the same session after the computer profile changed. Installed status checks observed fresh Codex and Claude profiles signed out and shared Cursor sign-in. The Cursor empty-chat check timed out. Live sign-in and model-backed resume remain open.
## 2026-11-30 — T-401 — Use the standard green for the active coordinator mark

Codex removed motion and color changes from the sidebar session title. The 12 px coordinator mark sits at the trailing edge of the title line and uses the standard green during confirmed work. Long titles truncate before it. [PR 315](https://github.com/kolotiloff/kotel/pull/315).

## 2026-11-30 — T-401 — Indicate active coordinator turns

Codex moved the small coordinator mark before the title. The mark and title use a green accent during observed work only. Idle sessions retain their neutral role mark. Chromium and WebKit verified the icon spacing, motion preference, and transitions between active and idle states.

## 2026-11-30 — T-156 / T-397 / T-401 / T-406 — Combine the release candidate

Combined the latency work with the remote chat and status, notification settings and activity icon changes from PRs 304–306.

## 2026-11-30 — T-156 / T-406 — Remote CLI replies and prepared archives

Codex batched ready messages, kept overloaded history replies off the mailbox consumer and prepared recent finished pages while idle. An isolated two-client TLS route exercises Codex, Cursor and Claude fixture success, failure and cancellation. Old and new binaries preserved pending mail across upgrade and rollback. The [report](reports/2026-11-30-transcript-latency.md#remote-cli-replies-through-a-separate-broker) records the measurements and limits. [Draft PR 307](https://github.com/kolotiloff/kotel/pull/307).

## 2026-11-30 — T-156 / T-406 — Live route timing and unread watch batches

Codex measured two routes to the installed broker with authenticated status reads. [PR 307](https://github.com/kolotiloff/kotel/pull/307) adds read-only batches to inbox watches and indexed pages across local continuations. The [report](reports/2026-11-30-transcript-latency.md) records route variability, the connection reuse probe, the archive stress case and remaining physical acceptance.

## 2026-11-30 — T-156 / T-406 — Retained transcripts and event latency

Codex implemented PC3 read recovery, local snapshots and retained grants, shared subscriptions, paged finished histories and coordinator event wake. Verified the slower TLS case, multiple readers, a disconnected executor and reader revocation on an isolated three-client network. See the [route timings and acceptance checklist](reports/2026-11-30-transcript-latency.md). Physical acceptance and release remain open.

## 2026-11-30 — T-126 — Shorten the lost-contact task caption

Codex shortened the status for own remote tasks and tasks shared by another computer. The tooltip retains the contact details. [PR 304](https://github.com/kolotiloff/kotel/pull/304).

## 2026-11-30 — T-156, T-401 — Open shared chats and mark continued assignments

Recognized a coordinator that continued an existing assignment and followed up. Hid the composer while opening a shared chat and applied the standard composer styling after a confirmed first page. Chromium and WebKit covered startup timeout, manual retry, pagination and a confirmed empty transcript. The transport check exercised a source using a delayed TLS connection to its broker. Physical device acceptance remains open.

## 2026-11-30 — T-344, T-371 — Align delivery captions and clean up short notices

Codex kept the sending and unconfirmed captions on the send-now row and removed final periods from compact action notices and composer feedback. Browser fixtures covered short bubbles at ordinary and narrow widths and checked pending, accepted and refused edits in Chromium and WebKit.

## 2026-11-30 — T-401 — Move popup dismissal into Notifications

Codex moved the existing popup mode from General to Notifications. Chromium and WebKit fixtures covered the menu on macOS and without a native bridge, the saved mode and the full selected label in narrow settings.

## 2026-11-30 — T-397 — Match chat activity icons to window controls

Codex set chat action and group icons to the shared 16 px size. The window fixture measures both types of icon and the spacing in the expanded list.

## 2026-11-30 — T-338 — Use Kotel in worker prompts and tools

Updated worker and owner-chat prompts and MCP registrations. Cursor migrates managed entries and retains custom entries. The feed still recognizes the previous namespace in saved chat events. The adapter fixture verified profile migration. Part of [PR 300](https://github.com/kolotiloff/kotel/pull/300).

## 2026-11-30 — T-410 — Retire model efficiency

Removed the report, separate collection, coordinator review workflow and associated export data. Checked the remaining references for cached MCP calls, network delivery and historical storage. A build 204 source fixture supplied completed and archived chats and an open question. The new code resumed each original conversation and preserved task totals and historical records on both SQLite layouts. Browser fixtures exercised ordinary Statistics and JSON export in Chromium and WebKit. Integrated into [draft PR 300](https://github.com/kolotiloff/kotel/pull/300).

## 2026-11-30 — T-406 — Reduce the streamed text batching interval

Reduced the interval from 150 ms to 60 ms. The first fragment still flushes immediately. [Draft PR 300](https://github.com/kolotiloff/kotel/pull/300).

## 2026-11-30 — T-406 — Wake task delivery after a commit

Added sender wakeups and a broker readiness watch for idle computers, plus faster window refresh and an active-turn wake for the existing explicit send action. Paired-client fixtures cover task acceptance, streamed text, verified reports, and a legacy broker. The journal separates provider turn startup, first public text and verified completion. Installed two-computer acceptance remains pending. [Draft PR 300](https://github.com/kolotiloff/kotel/pull/300).

## 2026-11-30 — T-344 — Send a queued message into the active turn

Added the per-message action and recall to the composer. A paired-client fixture checks note identity and deduplication, and an app-server fixture checks correlation to the active turn. Used a persistent send-now action in place of the redundant queue caption. The timestamp and compact copy, read-aloud, and recall actions reveal on hover or keyboard focus. The message bubble keeps its content width, and legacy notes without an acknowledgement have no send-now button. Moved window connectivity, launch and rendering warnings to the notification cards. Browser fixtures cover the delivery row at ordinary and narrower widths, loss and recovery of the client connection, blocked task launches, and resuming from the notification. Installed two-computer acceptance is pending.

The owner requested holding publication while response latency is investigated separately. Removed the legacy in-flow banner and the non-chat action error insertion from the main window. A late queue callback now gets a closed-store error during shutdown.

## 2026-11-30 — T-397 — Integrate streamed typing

Integrated the typing animation and its browser fixture from the window branch.

## 2026-11-30 — T-156 — Clarify shared chat loading and availability

Show the source computer during loading and timeout, use a separate confirmed-empty status, and keep a compact missing-report caption for legacy summaries. Chromium and WebKit exercised loading, timeout and retry, empty chat, and legacy summaries.

## 2026-11-30 — T-397 — Compact message actions and identify the coordinator model

Use adjacent 24 px buttons for actions under outgoing and worker messages. Display the model recorded on each coordinator message. Local Mac preview 219 keeps the existing delivery captions.

## 2026-11-30 — T-397 T-405 — Review and combine the remaining chat commits

Integrated the missing personal-chat reply commit. Shared-chat, queued-note recall, coordinator marks and compact activity were already present in build 217. Increased both gaps around outgoing bubbles to 48 px and inset adjacent timestamp and action rows by 8 px in local Mac preview 218. Uncommitted changes in another checkout were excluded from the commit audit.

## 2026-11-30 — T-405 — Accept ordinary replies in personal chats

Codex added completion with final assistant text for verified personal turns. The app-server fixture reproduces the screenshot's clarification and confirms that the same text alone cannot close a coordinator assignment. Paired-client fixtures cover remote delivery and replying in the saved session. The window shows the reply once and uses context-specific failure text. Physical two-device acceptance is pending.
## 2026-11-30 — T-397 — Equal gaps around outgoing messages

Use the standard desktop message spacing on both sides of outgoing bubbles, including beside live activity. The window fixture passed in Chromium and WebKit for live activity and saved notes followed by worker text.

## 2026-11-30 — T-156 T-404 — Combine shared task chat and queued-note recall

Integrated shared task transcript paging and text delivery with queued owner-note recall in Mac preview 216. Kept shared-note delivery evidence separate from ordinary owner-note acknowledgements.

## 2026-11-30 — T-156 — Send text in a shared task chat

Codex added the second phase to draft PR #299. A third paired computer sends via the task origin and reuses the executor's next-turn queue. Three loopback clients verified queueing, a lost confirmation and deduplicated retry, the sender name, and executor receipt with both storage layouts. Browser fixtures cover the composer, retained draft, retry, delivery labels and read-only fallback. No signed build or physical-device acceptance run was performed.

## 2026-11-29 — T-156 — Read task chats from a third computer

Codex implemented read-only transcript pages through the task origin. Three loopback clients verified remote worker text, paging and unchanged or updated responses with both storage layouts. Chromium and WebKit verified opening at the newest message, scroll anchoring, retry and fallback to an older client's report summary. No signed build was produced.

## 2026-11-30 — T-404 — Show the queue caption on paired computers

Use the same queue caption and close button for follow-up messages waiting locally or acknowledged by a paired computer. The caption and button disappear when the executor takes the message. The Chromium and WebKit window-switch fixture verified the transition and recall on both routes.

## 2026-11-29 — T-404 — Remove persistent queue captions

Codex updated PR #295 so only recallable local notes show the queue caption. A remote queue acknowledgement exposes the close icon alone, and delivery removes the footer. Browser fixtures exercise existing records without acknowledgements and local and remote delivery transitions.

## 2026-11-29 — T-404 — Recall a queued message to the input

Codex updated PR #295 to replace the dialog with direct recall. The browser checks local and remote recall, keeping a draft in progress, returning attachments, and preserving a note that reached the executor first. The loopback preview showed the text in the input after clicking.

## 2026-11-29 — T-404 — Shorten the queue caption and tighten its spacing

Codex shortened the local and remote queue captions to “Queued” in PR #295. The footer with the close button now sits 4 px below the bubble. Checked the placement in a 1280-pixel preview and added a spacing assertion to the browser fixture.

## 2026-11-29 — T-404 — Center the close icon on the first status line

Codex centered the close icon on the first line of the caption in PR #295. The browser fixture measures the icon against the rendered text. Checked the wrapped caption in the 1280-pixel loopback preview.

## 2026-11-30 — T-397 — Soften the reply placeholder

Adjusted the reply placeholder for both themes. The standard composer surface retains at least 4.5:1 contrast, and the readable chat preset retains its stronger palette. Built local Mac preview 215.

## 2026-11-30 — T-397 — Tighten message spacing

Moved standalone hover actions into the gap between messages. Measured 32 px before an outgoing bubble and 40 px before the next worker group in the activity fixture. Built and checked local Mac preview 214.

## 2026-11-30 — T-397 — Open chats at the end

Active chats and prefetched archive panes open at the latest messages. Verified initial placement, streaming at the end and reading above the end in Chromium and WebKit. Built and checked Mac preview 213.

## 2026-11-30 — T-397 — Simplify chat author labels

Removed repeated worker headings and show the known originating computer on coordinator notes. The chat fixture passed in Chromium and WebKit for both task origins. Built and verified the local Mac 1.0.18 preview 212 signature and archive checksum.

## 2026-11-30 — T-397 — Use one compact chat activity layout

Removed the display selector and the two alternate render paths. Saved display preferences are ignored. The compact chat fixture covers live command and wait headings, expanded work history, and the final reply. The combined local package is 1.0.18 preview build 211.

## 2026-11-29 — T-397 — Stabilize chat glyph colors and brighten the active caption

Command and activity-group glyphs stay muted during hover and keyboard focus. Active text uses a wider moving highlight and respects reduced motion. Chromium and WebKit passed the chat fixture. The combined local package is 1.0.18 preview build 210.

## 2026-11-29 — T-397 — Enlarge chat activity glyphs and clarify tool captions

Use an 18 px chat activity slot and an 8 px caption gap. Draw one leading rule on an expanded list and retain the list during feed refreshes. Use localized captions for coordinator tools and preserve the original identifier in the row tooltip. Chromium and WebKit passed the focused window fixture and the translation check passed.

## 2026-11-29 — T-397 — Refresh chat activity glyphs

Replaced the activity glyphs and task Stop mark. The chat work fixture passed in Chromium and WebKit. Both engines measured every rendered activity glyph and the Stop mark at 13 × 13 px inside a 16 × 16 px box at 4× capture scale.

## 2026-11-29 — T-397 — Group activity in a long-running chat

Live progress text stays in place across display modes. The running Compact group shows the latest action and keeps previous actions in its disclosure. A coordinator wait appears when the worker app server observes its start, without a duplicate on completion. Detailed gives long parallel commands readable captions. Completed activity starts closed. Stages shows a worker plan when available and reveals action rows directly. Chromium and WebKit passed the mode and disclosure fixture. Local 1.0.18 preview build 206 includes T-401 and T-404. It opened an existing remote coordinator chat through the installed client and showed the wait in a closed group. The public release remains unchanged.

## 2026-11-29 — T-397 — Separate chat status counts with commas

Codex replaced the middle dot in command groups and Stages summaries with a comma. Completed Stages summaries separate duration from the counts with a comma. Unknown tools use the same icon as terminal commands. The window fixture passed in Chromium and WebKit and checked the icon and a failed command group in all three modes.

## 2026-11-29 — T-397 T-403 — Publish build 204

Published [Kotel 1.0.17, build 204](https://github.com/kolotiloff/kotel/releases/tag/v1.0.17-preview.204) from `6a847a3b7503011f7034990e33aafcd956d733e9`. GitHub Actions [release run 124](https://github.com/kolotiloff/kotel/actions/runs/46334831601) verified the signed upgrade from build 203 and public channel delivery for Mac ARM64, Windows x64 and ARM64, and Linux x64 and ARM64. The final source passed the full local macOS checks and the focused window fixture in Chromium and WebKit. The three chat modes and model labels ship together with the paired task, attachment, HTML preview, provider command, usage and speech fixes.

## 2026-11-29 — T-397 — Show distinct icons for supported chat actions

Used the window action icon style for shell commands, scripts, tests, folder listings, file reads and edits, local and web search, page opening, subtasks, legacy plan updates, connected tools and unknown tools. Preserved the search count for web events and the same history in all three display modes. The owner chose the terminal icon for both shell commands and scripts. The translation check passes with the legacy web search title treated as feed data.

## 2026-11-29 — T-397 — Distinguish chat action icons

Restored action icons for shell searches, file reads and folder listings. Test runs use a flask. Unsupported commands and mixed command groups use the terminal icon. The command fixture checks the distinct paths and keeps the plan completion mark separate. Release workflow run 120 was canceled before publication to include this change.

## 2026-11-29 — T-397 — Choose a chat work display

Added Compact, Detailed and Stages to window settings. The setting applies to open chats and survives relaunch. Completed work can be opened in every mode, and the final response stays visible as its report is verified. The consolidated candidate includes T-403 and the local command activity and report fixes. Shell rows keep the terminal icon, including test commands and shell searches. Test outcomes are shown in the caption. The active command is shown separately in Detailed mode when multiple commands are running. A reasoning summary is separated from its duration label in the window and in transcript text. A dashed, animated ring and a highlighted row mark the current plan step. Reduced motion keeps the ring still.

## 2026-11-29 — T-403 — Show the selected model at launch

Codex updated the sidebar task row and executor chat to use the selected model until a reported model is available. Chromium and WebKit fixtures simulate a different reported model and check both labels in the open conversation.

## 2026-11-29 — T-397 — Remove dots from chat statuses

Removed the separator from completed command captions and the work history duration in both window languages. The browser fixture checks the exact rendered captions.

## 2026-11-29 — T-397 — Verify chat activity through report completion

Codex recovered the local review changes and reproduced loss of streamed commentary immediately before a report. The window now preserves that progress in the disclosure and reconciles the live answer with the authoritative report. A command owns its active status and clock. The idle text after command completion is gone, and a completed single command has an identifying caption. Chromium and WebKit verified the phase transitions, revised text with emphasis and an image, and stable history on reopen.

Built local Mac Preview 204 from `c9a4ddb4fd489754c918c5ac6b0d39f480fff917`. Verified the archive checksum, extracted app signature and embedded revision. A fresh task on the installed background client supplied 13 text deltas and two commands. The window reused the answer element at report receipt and verification across 1,247 sampled frames. The local native preview showed both command captions and the intervening progress in the finished chat. This run provided no reasoning markers. Fixtures exercised that phase and the optional public summary. Publication and the signed upgrade from build 203 remain pending in PR #279.

## 2026-11-29 — T-058 T-374 T-397 — Correct local review feedback

Resumed app-server turns subtract the prior cumulative model usage before recording the run. Settings pointer dismissal clears gear focus, and Escape retains keyboard focus recovery. Fast reply fragments immediately settle the previous animated fragment.

## 2026-11-29 — T-397 — Reveal incoming reply fragments

New plain text appears at receipt and gains contrast from left to right over 180 ms, including the first fragment and new paragraphs. Existing text and layout stay in place. Reduced motion and forced colors use ordinary text.

## 2026-11-29 — T-397 — Keep one streamed answer through report verification

Completed reasoning intervals under one second stay out of the work disclosure. A matching report adopts the streamed answer block at receipt, preserving it while verification finishes. An earlier progress message and tool disclosures remain in the work history.

## 2026-11-29 — T-389 — Align the attachment picker menu

The attachment popover shares the standard action-row styles and separates the file, folder and path commands by the small spacing token. File and folder actions clear their backgrounds immediately while disabled by the pending system dialog. Chromium and WebKit held both picker requests open and verified the spacing, neutral fills, cancellation and successful attachment.

## 2026-11-29 — T-389 — Add composer attachment previews

Image thumbnails and plain-text snippets appear above the existing input row. Text keeps its indentation, the file extension labels the card, and folders retain their own label. Chromium and WebKit checked preview rendering and the outgoing attachment payload. Recorded the window receiving five simulated Codex text deltas before the final report. Publication remains paused for local review.

## 2026-11-29 — T-384 — Disable the first-run wizard for local review

The owner paused publication and asked to hide the wizard while preserving its implementation. The window defaults the setup flag to off. Checks verify that a pending installation and a saved wizard step cannot surface it, that General omits the entry, and that the opt-in flow stays covered.

## 2026-11-29 — T-374 T-384 — Capture the release candidate UI

Captured the five first-run steps and the changed screens with fictional tasks and agents. The narrow file panel exposed multiline HTML action captions. The file panel now uses the single-line HTML menu styles, and the 650 px regression check confirms that the four captions fit and align in Chromium and WebKit. The idle revision-watch fixture starts with a saved project so its request counts measure idle traffic after project selection. Its unchanged-request and incremental-feed assertions passed on both engines.

## 2026-11-29 — T-371 T-384 — Prepare preview 204 for device acceptance

The owner requested publication of the integrated changes for morning device checks. The onboarding and dictation fixtures now answer the read-only task receipt poll separately from mutations. The existing assertions still reject unexpected writes. T-344 remains blocked and the current note queue stays active.

## 2026-11-29 — T-371 T-374 T-384 T-388 T-389 T-397 T-402 — Integrate the next preview candidate

Codex integrated seven follow-ups into draft PR #279 and repeated the targeted browser checks. Two independent audits on the first candidate found HTML menu geometry and focus, voice selection and installation, repeated speech reads and stalled playback, command row ordering and delayed scroll issues. The integrated fixes retain the feature behavior and add regression coverage. The report for T-389 records the local broker attachment validation. Repeat audits checked the integrated tree in both browser engines. The follow-up covers the HTML toggle and Tab and wheel dismissal, delayed scroll after more than two paint frames, and unchanged speech snapshots. It also updates the browser selectors for the menu and archive. A delayed Codex usage response could take focus from a newer composer command. The affected fixture reproduced the issue on the previous head and passed after the focus guard in both browser engines. The remote metadata follow-up restores unread receipts across window ports. Both browser engines and a Go fixture with the local HTTP server, control socket and SQLite exercised recovery after an unconfirmed response without resubmission. The live two-computer checks, durable Codex steering and publication remain open.

## 2026-11-29 — T-388 — Confirm local provider commands in the composer

Codex added catalog-backed reasoning selection for a local Codex worker draft and checks the account RPC before offering usage refresh. The existing model and command pickers handle the actions. Chromium and WebKit verified route and version changes and the effort in the submitted task. Fake app-server tests verify the metadata-only call sequence. Installed-provider acceptance and release remain with the owner. [PR #280](https://github.com/kolotiloff/kotel/pull/280).

## 2026-11-29 — T-384 — Re-enable optional first-run setup

Codex rebuilt the wizard around shared settings controls, separated agent selection from its model list, and added a shortcut to the first draft. Browser and isolated macOS checks exercised onboarding and permanent dismissal, including reopening from General. An upgrade fixture with the paused wizard's legacy marker stayed out of setup on launch. Branch: `codex/t384-first-run-setup`.

## 2026-11-29 — T-344 — Check Codex same-turn delivery

Codex checked the installed app-server 0.170.0 with fresh profiles and a loopback Responses stub. While the stub held the first sample, a stale turn ID was rejected and one valid steer returned the active turn ID while the correlated user item was absent from both events and `thread/read`. Killing the app-server at that boundary and restarting left the item absent. In a separate run, releasing the sample produced one matching user item in both lifecycle events, one copy of the note in stub input, and one history item under the same thread and turn after restart. A distinct steer after completion was rejected. No real model was called.

The [pinned response schema](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/app-server-protocol/schema/typescript/v2/TurnSteerResponse.ts) returns only the turn ID. The [pinned input handler](https://github.com/openai/codex/blob/rust-v0.170.0/codex-rs/core/src/session/turn_input.rs) returns after queueing and before rollout persistence. A matching `clientId` in a user item can confirm delivery. The API gives no durable disposition by operation ID for a missing item after a lost response or process exit. Kotel's existing pending notes are picked up by the next run, so sending one live without a resolvable disposition would make that fallback unsafe. T-344 stays blocked and the D-096 queue remains active.

## 2026-11-29 — T-386 T-346 — Reconcile release acceptance for Codex

Codex verified build 203 local and broker fixtures for incremental text and measured context. Live Codex timing, model changes, and compaction remain open because the local client owns the registry and no isolated remote test environment was available. PR #279 is the integration candidate for the HTML, chat and speech changes.

## 2026-11-29 — T-397 — Preserve chat position when the reply field resizes

PR #277 applies the new footer inset in the input event. Both local browser engines reproduced the previous 42 px inset mismatch and passed 240 growth and shrink updates per engine across three viewport sizes, at the end and above it. The browser assertion also checks the geometry in the input event.

## 2026-11-29 — T-374 T-397 T-402 — Integrate the next release

Codex combined PRs #275–278 in a single candidate and reconciled the overlapping handoff and task entries. The release candidate remains unpublished while integration and signed upgrade checks run.

## 2026-11-29 — T-397 — Count file reads and searches

Codex added separate localized counts for read and search groups in PR #277. The browser fixture exercises a shell search becoming a counted row after it finishes, live count updates with the group open, a mixed group and the same counts in completed work.

## 2026-11-29 — T-397 — Fold completed work above the final response

Codex added a disclosure for completed chat work. Chromium and WebKit fixtures verified ordered steps, a visible final report, keyboard activation, nested command disclosure and a separate history for the next turn. The WebKit pane fixture verified report files and images. The live view uses a text shimmer and a single running-command summary, with a one-time reveal for new long command lines. A slowed Chromium recording used a synthetic feed. Native installed acceptance is pending.

## 2026-11-29 — T-374 — Align the HTML preview actions

Codex aligned HTML preview action icons and kept their captions on one line. Chromium and WebKit measured both complete Russian labels inside a narrow split pane. The browser fixture reproduced the second label wrapping on build 203. Installed acceptance is pending.

## 2026-11-29 — T-374 — Record wrapping in the HTML preview menu

Codex recorded the owner's build 203 screenshot as a follow-up in PR #275. Keep each menu action label beside its icon on a single line and verify a narrow split chat.

## 2026-11-29 — T-401 — Publish Kotel build 203

PR #274 merged as `64bf6005c3e7a1f1ee59f1ca019de89cf61a14f4`. Release run 119 signed the draft, exercised updates from build 179 on the five native runners, and verified the public channel on all five. The public tag is `v1.0.17-preview.203`. Chromium and WebKit passed the window checks, and an isolated ARM Mac speech probe downloaded the runtime and Denis and generated audio.

## 2026-11-29 — T-397 — Fade in arriving text without delaying it

Codex kept new worker text in the existing paragraph and applies a brief fade to the appended plain-text span with no animation delay. The browser fixture observes the full text, retained paragraph, and exact animated suffix. Updated old assertions to match the approved archive alignment, date gap and tooltip punctuation. PR #274 tracks this release.

## 2026-11-29 — T-401 — Enable downloadable voices in the signed release

The public Mac app fetches the pinned speech runtime once, verifies the archive, and extracts only the executable before fetching the voice. The project-split fixture now expects the active phase after command or reasoning completion and preserves the initial waiting assertion. Release tracking is in PR #274.

## 2026-11-29 — T-402 — Extend message playback to Windows and Linux

Codex added verified voice downloads and local synthesis with the existing chat and settings controls. On Windows and Linux x64 the publisher's Denis voice downloaded successfully, the native engine generated Russian audio, and the waveform paused and resumed at the same position. Windows and Linux arm64 builds compile. PR #276. [Acceptance run](https://github.com/kolotiloff/kotel/actions/runs/46301988633).

## 2026-11-29 — T-397 — Remove duplicate transcript polling before release

Codex made the active feed use the revision watch while it is connected, keeping the faster fallback for older clients and interrupted watches. The browser fixture compares both agent colors in one render so a refreshed sidebar cannot detach one of the measured rows. Release tracking is in PR #274.

## 2026-11-29 — T-374 — Show interactive HTML directly in chat

Codex implemented the approved card with a source toggle and actions for copying HTML or opening it in a separate window. Chromium and WebKit fixtures verified compact sizing, interaction, retaining state during updates, copying the complete source, and separate-window rendering. Release work is tracked in PR #274.

## 2026-11-29 — T-372 and T-398 — Hide unused expansion and protect file menu dismissal

Only multiple chat or file panes expose expansion. Escape dismisses an open popover without requesting task cancellation. The pane fixture checks both the single-pane archive state and file menu dismissal before it sends a dictated reply.

## 2026-11-29 — T-372 — Continue the archive divider through the caption

The archive column supplies its caption divider in a side-by-side split. Chromium and WebKit verified its track, color and open, expanded, restored and closed states.

## 2026-11-29 — T-397 — Collapse the composer while a new task is sent

The composer uses its single-line height during submission and restores multiline input after a failed launch. Chromium and WebKit verified the width, height, disabled send button, exact payload and restored draft. Also guard a queued tooltip observation after its anchor clears.

## 2026-11-29 — T-133, T-395 and T-398 — Restore date spacing, preserve file names and check archived dictation

Returning to a tab completes a partially visible opening date and preserves a deeper scroll position. File cards truncate at the start and retain the full path for tooltips and copying. In the live Preview 197 reproduction, the installed background client withheld continuation permission for a completed owner-archived chat. The release branch already supports continuing that chat. The browser fixture covers the full dictation, send and archive transition, with local and remote continuation covered by the core tests.

## 2026-11-29 — T-337 and T-398 — Move the repository and align long file paths

- Moved the GitHub name reservation to `kotel-reserved` and renamed the original repository to `kotel`. Confirmed ID `1446727582` and the old release link redirect.
- Keep file paths and missing-file captions in the left column and change counts in the right column. The WebKit pane fixture passed with a wrapped Windows path.

## 2026-11-29 — T-372 and T-374 — Build Mac Preview 197

- Rebuilt the native shell and the bundled client from 9488a4f5654a04dd5bc795525019c5688ec9e202. Kept the existing audio executables and framework. Verified the signed app, unpacked ZIP, checksum, and launch against the installed background client.
- WebKit file, conversation-switch and full pane fixtures passed. The pane fixture checks that the delivery caption matches worker status typography.

## 2026-11-29 — T-372 and T-374 — Expand any workspace tile

- Use the same diagonal-arrow control in conversation tiles, docked files, split file tiles, and the right-hand file viewer. Restore the original grid, draft and archive visibility. Move files between tiles by dragging or use the file menu to return one to the right column.
- Chromium and WebKit passed the expansion and restoration assertions. The broader pane suite still reaches its existing 12 px delivery-caption assertion, which currently renders at 14 px. Focused Go local UI checks passed.

## 2026-11-29 — T-374 — Add interactive HTML document previews

- Project HTML links and complete HTML code blocks can open in the transcript or in a separate window. File tabs can switch between the rendering and the source. The isolated preview allows inline scripts and styles, plus supported local media embedded by the scoped project file reader.
- Chromium and WebKit verified the three surfaces, local interaction, navigation isolation and retained preview state. Focused Go checks, Swift type checking, native WebKit fixtures and Windows/Linux amd64 package builds passed.
- A read-only check on the owner's button example found all seven textures and one font in the generated preview. The complete Go race suite was stopped after the focused race checks passed. The wider browser runs reproduced pre-existing live-phase and idle polling expectations.

## 2026-11-29 — T-397 — Keep outgoing delivery status below messages

- Remove the old confirmation after answering a worker question. Render task acceptance and follow-up delivery outside the message bubble. The conversation switch fixture passed in Chromium and WebKit.
- T-390 reserves scrollbar space for the agent limits list only when it overflows. The focused checks passed in Chromium and WebKit. The broader suite reaches a stale live-phase assertion after the limits checks.

## 2026-11-29 — T-133, T-295 and T-375 — Build Mac Preview 196

- Rebuilt the bundled client from a58a61f201bb30ef4269d911335ac8378b38a273 and retained the native shell and speech payload. Signature, archive and launch verification passed.

## 2026-11-29 — T-133 — Preserve the opening date gap through resize

- Use one gap for both sides of the opening date. Preserve manual scroll positions and restore the opening when a resized, end-following thread would clip the date.
- The focused pane resize check and conversation switch suite passed in Chromium and WebKit. The full pane suite reaches the existing status typography assertion after the date checks.

## 2026-11-29 — T-295 and T-375 — Clarify tooltips and align composer controls

- Write sleep hints as complete sentences and use a colon between filter or access labels and selected values. Give action and status hints plain wording.
- Apply the same leading and trailing inset to the lower composer row. Chromium and WebKit checked all three sleep hints and measured equal insets and the shared microphone centerline in the draft and reply layouts at two widths. GitHub HTTPS credentials were unavailable for the branch push.

## 2026-11-29 — T-276 and T-390 — Match the accepted limits and tooltip details

- Restored comma separators. Applied the approved panel, card, border, bar, and tooltip fills in both themes. Used sidebar metadata typography for limit details and inset dividers with balanced visible spacing between providers.
- Chromium and WebKit checked visual geometry, colors, metadata font size, and hint text with fixture data. Local Preview 195 uses 8c59a4dc07faf86b25dc17a8d972b1c4d26abbda.

## 2026-11-29 — T-390 and T-375 — Refine limits cards and button hints

- Applied the approved compact tooltip and per-computer cards. Use a gray track for unknown and expired usage. Align the archive toggle and filter.
- Chromium and WebKit fixtures passed tooltip timing, keyboard dismissal, changed labels, limits rows and archive alignment with a Markdown file open. Built local Preview 194 from 30084f81f0651dda6a6fc2c1ae7d90851b0d95da and verified the bundle signature, archive checksum, local UI Go suite, and native window launch. GitHub HTTPS credentials were unavailable for the branch push.

## 2026-11-29 — T-395 and T-397 — Continue archived chats and stabilize new tasks

- Use the standard composer for archived conversations, and clear the archive state in the same transaction that accepts their continuation. Chromium and WebKit cover the composer, model selector, dictation control and return to the sidebar. Store fixtures cover local and network continuations.
- Keep a new task selected until the sidebar finds it and change the waiting phase once the worker produces activity. Both browser engines cover a delayed sidebar, incremental reply fragments, and completion. The observed Mac turn submitted only a tool report. Owner-chat prompts now request public text before the report, with real provider acceptance pending.
- The full non-race Go suite and focused race checks passed. The larger pane fixture still stops at an older assertion that equates the font sizes of the delivery caption and timestamp. The same assertion fails on Preview 193 source.

## 2026-11-29 — T-397 — Build Mac Preview 193

- Built and opened the owner-requested local preview from d49c15a2146b73566a7771f907b0476fd109bba8. Verified the bundle signature, archive checksum and local interface startup. The installed app reports build 178 and GitHub lists build 179 under the same short version. The original repository and reserved Kotel repository still have separate identities.

## 2026-11-29 — T-397 — Keep reply submission in place

- Show pending submission in the reply composer and keep the worker's live status independent. Preserve the reader's scroll position and update an existing delivery caption without replacing the message controls. Use one activity indicator and animate new owner messages with opacity.
- Focused Chromium and WebKit checks passed for delayed submission, refusal, confirmed delivery, reduced motion and live phase transitions. The full browser runs still reach the previously observed scroll hit-test and idle watcher assertions. Recorded the updated chat using synthetic events.

## 2026-11-29 — T-397 — Keep the live phase in one row

- Separate the current phase from the command counts. Keep the phase row mounted across changes and fade its label under normal motion settings. Preserve open command groups and update the streamed paragraph itself for plain text. Existing tool and message controls remain interactive as output arrives.
- Focused Chromium and WebKit scenarios passed, including reduced motion and retaining the same status, command group and paragraph elements. The two full browser checks still reach the previously observed scroll hit-test and idle watcher assertions. The local UI Go suite passed. Recorded the behavior with synthetic provider events.

## 2026-11-29 — T-397 — Preserve command groups during live chat updates

- Command timers stay with the corresponding group until the worker records completion. A single tracked command keeps its group when it finishes, so the disclosure remains open when the agent changes phase. Command completion does not split streamed text, and tool lifecycle messages preserve ongoing thinking.
- The six-stage fixture passed in Chromium and WebKit and generated screenshots of the real window in WebKit using synthetic events. The later scroll hit-test and the idle watcher request-count assertion also fail on the previous revision. Local UI, provider and supervisor checks passed. No live provider run was started.
- Extended the remote coordinator fixture with a standalone coordinator for the same project on the requesting computer. The remote coordinator receives its worker report, the standalone chat retains its local role, and its waiting tool does not receive the remote chat’s report. Both legacy and split stores passed; the same-computer takeover check still passed.

## 2026-11-29 — T-397 — Keep draft submission inside the composer

Show pending submission in the draft field and disable its controls until the request returns. Keep the draft after a rejection.

## 2026-11-29 — T-397 — Share typography for conversation statuses

Match the delivery caption to the worker status style. Allow it to wrap with space reserved for the compact timestamp and actions, independently of the message width. Preserve the opening scroll position as transcript and composer sizes change. Use a separate message for a generic notification error. The owner confirmed a macOS test banner after enabling notifications, and the macOS log confirms a real task completion banner.

## 2026-11-29 — T-133, T-397 and T-401 — Review Mac notifications and opening date

Surface macOS permission or delivery failures and add a test button. Poll notification events while the window is in the background. Open active chats at the date and mark the observed thinking phase. The owner accepted Preview 190 voice controls; live banners and remote streaming remain to be checked.

## 2026-11-29 — T-401 — Keep voice download actions stable

Update the progress label without replacing the Cancel button. Use the shared green for the coordinator icon. The local UI Go suite and the Chromium and WebKit checks passed.

## 2026-11-29 — T-401 — Align notification and voice controls

Use the standard switches for notification preferences and right-align voice actions at their natural width. Checked both themes and widths in Chromium and WebKit. Built local Mac Preview 189.

## 2026-11-29 — T-397 — Restore hover on conversation actions

Codex restored the timestamp and actions for outgoing and worker messages. Chromium and WebKit checks cover pointer movement, copying and staying visible through a feed refresh. Preview 188 is built locally for Mac acceptance.

## 2026-11-29 — T-133, T-395, T-397 and T-401 — Keep chat navigation and playback responsive

Codex retained the outgoing transcript during archive loading, added in-chat restoration, and kept the scrollable date visible in short chats. Read active output independently of the sidebar. Added stateful playback controls, more Russian voice choices, and notifications for a coordinator's final response. Live provider and updated-peer acceptance remain pending.

## 2026-11-29 — T-396 and T-397 — Coordinate from a chat running on a peer

Admit explicit remote owner coordinator starts and preserve ordinary worker permissions. The three-computer fixture delivers a worker report through the coordinator to the originating chat in both storage layouts. Active transcripts refresh faster on older clients. Split chat clicks dismiss dropdowns in the surrounding window.

## 2026-11-29 — T-361, T-393 and T-397 — Keep the remote composer and delivery status current

Reproduced a disabled follow-up in a browser fixture where the remote report arrives ahead of the sidebar snapshot. Use the newer task state, keep outgoing delivery beside the timestamp, and preserve readable Markdown columns in the narrow file reader. Local preview queued for the next release.

## 2026-11-29 — T-391 — Offer published updates and add a project shortcut

Use published release data to offer updates to other computers. Show a check when either version is unknown. Open the existing new project dialog from a shortcut in the sidebar.

## 2026-11-29 — T-397 and T-401 — Align statuses and message actions

Keep terminal states next to worker actions, reuse the chat status spacing for live activity, and align the timestamp with the visible footer icons.

## 2026-11-29 — T-401 — Local conversation audio and notifications

Added local speech output and voice downloads, per-event notification preferences, and a coordinator mark at the session level. The branch carries the chronological archive and earlier conversation fixes. The downloadable engine is bundled in the local Mac preview pending release packaging.

## 2026-11-29 — T-400 — Use consistent task durations

Show one minute as the minimum in the shared task duration formatter for running and finished tasks. The window fixture covers short completed chats in the sidebar and archive. Queued for the next release.

## 2026-11-29 — T-398 and T-399 — File availability and separate agent history

Mark confirmed missing paths in report cards and keep the existing file viewer for available paths. Add an explicit per-agent profile choice for future tasks and retain the saved profile of existing tasks. Use browser fixtures and offline tests for the file rows, profile selection and saved task binding. Queued for the next release.

## 2026-11-29 — T-397 — Conversation statuses and remote partial output

Apply one style to service captions in the conversation, and retain the worker header while awaiting first output. Use real provider chunks and shorten the mailbox interval while network runs are active. A simulated standalone coordinator verified report delivery and unchanged executor permissions. Browser and loopback fixtures used fictional tasks. Queued for the next release.

## 2026-11-29 — T-396 — Coordinate through a direct chat

Added an explicit owner-message opt-in and exposed the existing project task tools in the saved conversation. Fake two-computer fixtures covered delegation and delivery of a worker's report in the original chat on both storage layouts. Store tests verified receipt checks and preserved session identity across continuation. Queued for the next release.

## 2026-11-29 — T-395 — Show one chronological archive

Codex merged archive rows across the selected projects into a single completion-time order. The window fixture covers interleaved projects, older history, and selecting one project.

## 2026-11-29 — T-391 — Display the installed build in network updates

Keep the complete installed version in the review column, including the build number. Verify the same-release update case, the version during installation, and the replacement after the device confirms the update.

## 2026-11-29 — T-367 — Show parallel work in the public overview

Capture both themes from the current window in Chromium with fictional projects and agents. Show two active conversations side by side and a third project in the sidebar. Update the README to describe split conversations, reply controls and file previews.

## 2026-11-29 — T-391 — Check the notification stack independently of restart status

Count the remote update cards in their own stack and verify that the local restart status is hidden in this fixture. The restart control shares the window overlay but is separate from the three-card queue. PR #267.

## 2026-11-29 — T-133 — Match spacing above and below the opening date

Dated chats use the same message spacing above the date and before the opening message. The date remains part of the scrollable thread. Scrolling text fades into the reply footer across the same width as the message column.

## 2026-11-29 — T-133 — Scroll the opening date with the conversation

Restored the centered date as the first item of the thread, with the standard gap before the opening message. Kept the scroll viewport below its own tab in single and split layouts.

## 2026-11-29 — T-268 and T-361 — Open report image links in the picture viewer

Read bounded raster previews from the registered project. Open them in the main window viewer without replacing the file tab. The window fixture opens a linked JPEG from a split chat while Markdown is visible. PR #267.

## 2026-11-29 — T-361 — Keep the archive caption consistent

Extend the caption divider above the archive when files are open beside the chat. Center the shared compact archive button in the caption. The pane fixture checks the divider and button with a Markdown file open in both single and split chat layouts. PR #267.

## 2026-11-29 — T-133 and T-390 — Keep the date visible and simplify the limits ring

The conversation date has a fixed row below each task tab, outside the scrolling message list. The sidebar limits button shares the context meter's outline in a single neutral color. PR #267.

The date also falls back to the opening message when task records omit the date. An isolated native WebKit window with a fictional chat verified the centered date below the 44-point caption.

## 2026-11-29 — T-390 — Share the limits ring style

The sidebar limits icon uses the same ring dimensions, stroke and accent as the chat context indicator. Its arc is static. The window fixture compares both rendered rings and their measurements.

## 2026-11-29 — T-133 — Keep the conversation date reachable

A live feed refresh respects an explicit scroll to the beginning even in a short conversation. The pane fixture checks the date after a refresh with a 24-pixel scroll range, then checks the start of the feed under the split headers with and without the file reader.

## 2026-11-29 — T-361 and T-391 — File preview and update menu

Attach the tab and its content to the destination before closing an empty source pane. The window fixture moves Markdown and a script below a single chat, then beside it, follows the same report link, and closes and reopens each file. The file viewer uses the shared command palette for recognized source files. The fixture verifies light and dark colors, exact source text, and the marked line inside a multiline comment. The settings menu uses a single circular arrow for the update check.

## 2026-11-28 — T-268, T-361, T-363 and T-390 — Pictures, file tabs and limits

The main window opens images from any pane and coalesces wheel zoom updates. Markdown and text open in a one-third reader column with tabs, Markdown source view, and a file actions menu, keeping the existing conversations visible. Report disclosures retain their open state through feed refreshes. They use the shared compact card, show three files initially and place Collapse list below all remaining entries when expanded. The pane fixture measures the spacing around the card, its file rows and its disclosure in both states. The limits list indents agents and keeps dividers between computers. The reader header participates in native title bar hit testing. An individual file can dock beside the current task or be moved into a split by dragging over a pane body. The chat tab loses selection when a docked file is active. Chromium and WebKit exercised single-chat and multi-chat drops, independent file placement, and selection. Remote reports open existing copies from the registered local folder of the same project. The local preview supports this with an older running background client by reading committed project data without opening writable storage.

## 2026-11-28 — T-385 — Activity in the conversation

Live phase labels scroll with the messages. Running commands use the action group and show the current command alongside completed commands. The completed count stays visible between activity phases. Reasoning is shown from provider lifecycle events with no reasoning content in the feed.

## 2026-11-28 — T-363, T-390 and T-393 — Report files, limits and access

The file rows follow the text line height. The card starts one section gap below the report, and the expansion uses the existing action chevron. Computer groups in the limits popover have matching insets, with rules between agents. Full access uses the red status color in the composer and access menu.

## 2026-11-28 — T-248, T-390 and T-391 — Chat footer and update review

The chat footer follows observed turn activity, and the conversation keeps spacing beneath named senders. Network update checks report progress per device, and the review has a shared dialog header. Usage percent follows reset time after a comma.

## 2026-11-28 — T-390 and T-393 — Limits and access cues

Codex used a static ring for the sidebar limits button and switched the reset label to local calendar time. The limits popover identifies missing measurements. The composer shield distinguishes full, restricted, and executor-defined access, and the continuation menu identifies the known current setting.

## 2026-11-28 — T-088, T-380, T-393 — Chat controls after an upgrade

Codex enabled dictation by default, clarified unavailable microphone hints, and hid the coordinator's token footer in the chat. Remote chats closed by an older build can be continued when a saved terminal report confirms the latest close. The executor still validates the requested continuation.

## 2026-11-28 — T-391 — Refresh the open network update review

Codex refreshed the review from live update results and device presence. The Chromium and WebKit fixtures verified that a confirmed installation updates the open dialog while the device is still reporting its old version, and that a presence update also refreshes the row.

## 2026-11-28 — T-391 — Keep chat tabs in place when an update waits

Codex moved the local restart-wait status into the fixed window notification stack. Chromium and WebKit verified that showing and hiding the status leaves the task tab at the same position, and that opening the restart details still works.

## 2026-11-28 — T-338, T-393, T-394 — Verify the combined Kotel preview

Codex published preview 152 in release run 114 after the split-window checks passed on PR #262. Signed upgrades and the public channel passed on macOS arm64, Linux amd64 and arm64, and Windows amd64 and arm64. The isolated Mac MCP rehearsal preserved the project and device identity across 119, local 152 and rollback to 119. The live Mac still held an uncertain run, so its data root stayed in place.


## 2026-11-28 — T-393 — Keep the split model menu open

Codex cancelled the preview 151 workflow after the Linux WebKit job timed out selecting a model. Model menus now follow their trigger when the viewport changes, and identical refresh values leave the trigger intact. The task pane fixture checks an open menu through a viewport resize and compares empty composer positions separately from draft height. The Windows runtime check retains the complete SQLite suite with a 15-minute package budget after the hosted run reached the old limit during a database flush. The Mac and Linux race runner uses the same 25-minute package budget as the existing older-Go job after the stable-Go Mac job reached 15 minutes in the core suite.

## 2026-11-28 — T-363, T-393, T-394 — Report files and conversation panes

Reused the draft model picker in saved conversations and supplied the peer catalog to embedded panes. Added a themed loading state for embedded conversations. Remote reports now carry the verified file changes from the publishing run. Older reports use their explicit file lists, and Codex line counts come from the diff hunks. Chromium and WebKit passed the related pane, archive, file and dictation scenarios. The release uses the existing signed update channel.

## 2026-11-28 — T-393 — Chat continuation settings

- Added model and access menus to the chat composer and routed their selections through the same-session continuation after the current run ends.
- The remote continuation uses a versioned delivery so older executors cannot silently launch the turn with the previous settings. The worker's current launch policy still bounds access.
- Added local and network continuation fixtures and a split-window composer scenario. Live provider acceptance remains pending.

## 2026-11-28 — T-380 Match dictation Stop and Send styling

Codex removed the separate circular background from the dictation Stop button. It now uses the existing quiet icon-button style. The pane fixture compares the dictation Stop and Send treatments at rest and on hover.

## 2026-11-28 — T-380 Keep the existing send button treatment

The owner confirmed the requested change was to Stop and Send behavior. Codex restored the existing arrow, transparent background, and hover treatment in both composers.

## 2026-11-28 — T-372 Composer context alignment

Codex moved the draft access control below the field and showed the assigned project and computer in the same row of existing conversations. The split fixture checks matching row height and alignment while a task is drafted beside a conversation.

## 2026-11-28 — T-380 Composer action and dictation submission

Codex kept the microphone at the right edge and used the neighboring action for Stop while a task is active and the chat field is empty. Text and dictation show Send in the same position. Send during dictation waits for successful transcription before submitting.

## 2026-11-28 — T-372 Start tasks in the active pane

Codex kept the new-task composer and the submitted conversation in the active pane in draft PR #261. The pane fixture submits a task in a split and checks that both columns keep their positions.

## 2026-11-28 — T-372 and T-389

- Use a closeable, full-height caption tab for the default conversation. Closing the last tab opens New Task.
- Add reply attachments to notes, answers and continuations. Local and peer fixtures exercise retry validation, an outdated executor and receipt-scoped delivery. Stopped personal chats stay in Projects until the owner archives them. A coordinated stop still goes to history. Local build 119 needs a background update for the current archive behavior and binary replies.

## 2026-11-28 — T-372 Sidebar switching and split drops

Codex made task clicks in the sidebar, Statistics, and Archive reuse the active pane and separated task drag sources from computer reordering in draft PR #261. The conversation body and caption accept split drops. The pane fixture covers selection, preserved layout and drafts, and previews near the middle and on the heading. The default conversation uses the same closeable tab. Closing the last tab by mouse or keyboard returns to the new-task screen, which stays open on refresh.

## 2026-11-28 — T-375 Full-height chat scrollbar

Codex extended the scrollable viewport to the pane edge in draft PR #261. The footer height is reserved in the scrollable content so the last message actions stay above the fixed composer. Tab close and sidebar add buttons highlight the glyph alone.

The upper pane tabs now occupy the shared caption row with the archive toggle. Dark mode uses a slightly lighter text color for the primary sidebar labels.

T-372 preserves the previous active pane when focus moves between visible tabs, including a regular tab displayed alongside a split. Statistics opens the chosen conversation through the same pane routing when tabs are open. Full-height tabs share the sidebar task fills for selection and hover. The archive toggle keeps the same position in single and split layouts.

T-390 reduces the limits header to the title and computer filter, increases the bottom inset, and dismisses the popover when the user clicks an embedded conversation.

## 2026-11-28 — T-372 Split task workspace and T-341 Dock icon

Codex replaced layout presets with edge-based splits in draft PR #261. Pane-local tabs use the regular conversation and composer. The macOS icon is smaller, with a softer reflection over both sides.

## 2026-11-28 — T-375 Inline conversation notices

Codex restored the shared content gap between the reply composer and connection warnings or action errors. The window fixture checks the connection warning and the normal layout after reconnection.

## 2026-11-28 — T-341 Dock icon contour

Codex made the existing edge sheen more visible in local build 129. Pixel comparisons at every shipped size confirmed the changes stay along the sides and preserve the artwork’s alpha.

## 2026-11-28 — T-375 Reply composer clearance

Codex increased the scrolling inset below the last message actions to 32 px in draft PR #261. The window fixture checks the gap while hovering the timestamp and after the reply field grows.

## 2026-11-28 — T-380 Voice typography

Codex used standard setting rows inside the Voice cards, combined the microphone label with its test button, and gave the speech-language value enough room to fit. Preview 127 retains the Dock icon’s contour reflection.

## 2026-11-28 — T-056 Task access menu

Codex added provider-specific access descriptions to the task menu and simplified the wording of both access switches. The remote menu describes full access as a request. Preview 126 uses a thin reflection along the existing macOS Dock icon contour after the side-lighting review.

## 2026-11-28 — T-380 Inline dictation

Codex added a microphone-level history, separate Cancel and Stop controls, and an inline recognition state to both composers in draft PR #261. Chromium and WebKit verified stable composer geometry and the recording interactions. The native Swift shell type-checked. Build 122 predates the change.

## 2026-11-28 — T-380 and T-387 Review follow-up

Codex moved Voice section headings inside their cards, added status and removal for downloaded models, and hid sidebar task shortcuts for groups without a launchable model. The native removal fixture checked removal of selected and unselected models and refusal during recording. Build 122 predates these changes.

## 2026-11-28 — T-380 Voice preview feedback

Codex fixed overflowing settings selectors, added received size and percentage to model rows, and added a ten-second microphone check with early stop, local playback and optional transcription. Chromium and WebKit verified selector geometry and the simulated download and microphone flows. The native Swift shell type-checked. Build 121 predates these review changes. The revised Mac preview and live microphone acceptance are pending.

## 2026-11-28 — T-380 Voice preferences

Codex added a focused-composer keyboard shortcut with hold and toggle modes, spoken language, a system microphone test and optional stop after silence. Both browser fixtures exercise the bridge. Native Swift type-checking passed. Live input and the next native bundle remain pending.

## 2026-11-28 — T-368 and T-387 Chat and agent settings

Codex clarified the manual CLI picker label, rendered the status rows before showing the dialog, stabilized its scroll gutter, and removed the extra padding below the last status row. The chat now leaves a 16 px inset between its bottom content and composer.

## 2026-11-28 — T-369 Dark theme text refinement

The owner approved the regular window typography in local build 120. Codex slightly brightened the main and secondary text in the standard dark palette for the next owner-requested bundle.

## 2026-11-28 — T-380 Local dictation work in progress

Codex built the requested Mac typography preview from the tree in PR #260. In parallel, Codex added downloadable model controls, local recording and offline transcription code, and packaging for a pinned standalone recognizer. The browser bridge fixture passed in Chromium and WebKit. The pending native bundle and microphone acceptance are separate from today's typography preview.

## 2026-11-28 — T-384 and T-390 Mac review follow-up

Codex added the shared computer filter to agent limits and moved scrolling into the list beneath the header. The context-window popover uses the same insets. The local Mac preview uses the installed appearance and font as defaults. The dark palette remains the T-369 version already published in build 119. Codex paused the first-run wizard after the native review and retained the saved default model and direct chat. The computer menu now shows one contextual update action and stays open while the pointer moves. Gear menu hover highlights only the hovered row. Both composers now use the same 8 px inner spacing and 12 px button corners. Agent settings show only the local roster in the new window. Installed provider rows omit task counts. The agent dialog uses the standard divider below Models and status marks for CLI installation and sign-in. The sidebar limits filter still covers all computers. Update notices use a fixed window inset even above Settings, and short update titles omit final periods. The network review opens during the check and supports updates per computer or for the remaining eligible computers together. Window headings, labels and author names use regular weight, with grayscale font smoothing where supported. Statistics reserves chart space on first open and keeps results for the displayed period until their replacement arrives. Downloadable voice models are open work. The owner will request the next local build when ready.

## 2026-11-28 — T-391 settings follow-up

The local review bundle now opens beside the installed Mac window by using a separate bundle identifier and desktop lock. A new release run is building a private draft pending owner approval.

Codex moved the network update check into General, directly after the local version row. The sidebar gear now opens a menu with Settings, Check for updates, and Feedback. The update review and request flow passed in Chromium and WebKit. A follow-up removes the dropdown width from the first-run action in General. The first build 120 release run was cancelled for local Mac review. The preview packaging option attaches to the installed background client without rebinding the installed executable.

## 2026-11-28 — T-384, T-386, T-388, T-389, T-391 and T-392

Codex integrated the first-run flow, normal Codex worker streaming, local Codex usage, binary attachments for new tasks, manual update checks, and sleep modes on [PR #257](https://github.com/kolotiloff/kotel/pull/257). Window review checked both themes and browser engines, and corrected settings heading hierarchy, notice stacking and keyboard focus. See [HANDOFF.md](HANDOFF.md) for remaining installed checks and follow-up scope.

## 2026-11-28 — T-390 Sidebar limits

Codex added a sidebar popover for recorded agent usage windows and preserved the optional account plan from the existing limit read. Fixture checks in Chromium and WebKit cover usage, reset timing and stale remote snapshots. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-387 Group shortcut hover refinement

Codex moved the trailing New Task shortcut to the outermost group headers. It appears on row hover or keyboard focus and shares the row highlight. The button uses the row inset and centers vertically. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-387 Task shortcuts and composer inputs

Codex added project and computer shortcuts, a consistent context percentage label, installation groups, attachment chips and drop handling, and a slash picker for built-in window actions. The screenshots use the embedded window assets and fictional data in WebKit. Provider-native commands, remote binary transfer, and a Finder drop in an installed build are still unverified. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-385 Chat activity and manual archive

Codex added activity feedback, Claude Code reply fragments, a one-minute delay for the final process warning, and owner-controlled archives for personal chats. Scoped coordinator MCP archive reuses the task history action. The Codex worker transport remains T-386. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-383 Rendered icon audit and T-384 First-run setup outline

Codex measured painted SVG bounds and control hover fills in WebKit, shared the folder and dynamic close artwork, and aligned the local update status viewport with the action button. The optional first-run setup is recorded in T-384. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-382 Lighter task window headings

Codex reduced the project, conversation, archive, and computer heading weights and compared both revisions in WebKit. The published README images were refreshed in the branch. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-381 Keep the composer available while stopping

Codex kept the owner’s composer editable through the stop transition and verified draft preservation. The Apple Speech notice reflects that error 201 can refer to Siri or Dictation. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-380 Dictation layout and action icons

Codex found the macOS Dictation-disabled error in the speech service logs, added a specific UI status and kept it out of composer layout. The selected model separates provider and model visually. Updated action icon geometry and the fictional HiDPI README screenshots. The data move sequence is recorded in D-248. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-379 Reply footer and icon inventory

Codex centered reply labels using the selected font's cap height and aligned them to the shield and meter. An icon inventory identified the 20 px archive artwork as a candidate for sharing the 16 px model group size. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-378 Computer versions in context menus

Codex removed the version footer and update actions from project folders and kept them on computer headings. Chromium and WebKit passed the grouped sidebar checks. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-377 Task grouping and draft workspace controls

Codex added project-first computer grouping, routed Open folder through the existing project setup, and confined model scrolling to the options. The reply footer aligns its labels and icons. The update action uses the standard highlighted menu row. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-28 — T-376 Coordinator link detection and menu polish

Codex fixed recognition of existing MCP connections through the app's compatibility link, clarified the folder-scoped connection status, and adjusted the update labels, task status separators, grouping menu and model list. The packaged macOS icon fills more of the tile. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-27 — T-375 Conversation footer and shared controls

Codex moved the access detail below the reply input, aligned message times to the corresponding text edge, and displayed Stop as a system event. Task tabs and drop targets follow the toolbar spacing. Archive and main window icon buttons share the same compact style. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-27 — T-374 Project reference tabs and compact controls

Codex added document tabs, a separate preview action, provider sections in model search, and text actions in update menus. Inter is the initial font, Settings navigation is wider, and message actions appear on hover and keyboard focus. See [PR #257](https://github.com/kolotiloff/kotel/pull/257).

## 2026-11-27 — T-373 Resumable conversations and window edges

A saved chat accepts another message after Stop. Core tests exercised local and remote continuation, duplicate submission, and stopping a resumed turn. The comparison board uses single dividers, the macOS chrome shares one row, and composited Linux windows use a transparent underlay. Chromium and WebKit exercised split views and the resumed composer. Native appearance remains to be observed.

## 2026-11-27 — T-372 Task panes and update feedback

Codex fixed secondary feeds to match the window API and verified simultaneous task messages, independent drafts, the top tab strip, and direct sidebar drops in Chromium and WebKit. Update controls share a centered spinner. Update menus close on pointer exit, and compact confirmations sit at the top right of the window.

## 2026-11-27 — T-338 and T-365 build 119

[PR #253](https://github.com/kolotiloff/kotel/pull/253) merged the desktop migration and task controls after [all eight checks passed](https://github.com/kolotiloff/kotel/actions/runs/46090410913). The font menu sizes itself to its longest label. Chromium and WebKit verified the complete label and its checkmark. The [signed release workflow](https://github.com/kolotiloff/kotel/actions/runs/46092302620) was dispatched for 1.0.16-preview.119 from the merged source.

## 2026-11-27 — T-338 and T-361 through T-372 desktop integration

The release branch combines provider compatibility, the macOS bundle path migration, on-device draft dictation, file previews, verified change summaries and simultaneous conversations. The signed-install harness now exercises the old managed commands through two bundle replacements. Native microphone input and the owner’s Dock item still require observation on an installed Mac.

## 2026-11-27 — T-370 and T-338 release integration

Codex moved the offline timestamp into the computer row, compacted Statistics, moved Efficiency counts into expanded details, and integrated relative chat timestamps and provider-specific MCP compatibility.

## 2026-11-27 — T-370 through T-372 Task window review

Codex refined the Statistics insets, matched Efficiency row spacing to Archive, widened Settings navigation, aligned context details, and added last-contact information for offline computers. [PR #253](https://github.com/kolotiloff/kotel/pull/253) carries the window changes. T-371 and T-372 specify shared task naming and lifecycle, and simultaneous task conversations.

The T-365 follow-up groups the update control with the installed version, aligns the menu insets with shared menus, and adds an optional dismissal timer to the standard notice close control.

## 2026-11-27 — T-365, T-366 and T-369 Window review follow-up

Codex restored the Connection mode styles, pinned update notices above the conversation, reused update icons in context menu footers, and applied font preferences throughout the window. The dark sidebar is slightly darker and ordinary text is brighter. A combined isolated preview includes the relative timestamp from T-368 and compares both sidebar highlights. Chromium and WebKit checks passed for window controls, project and sidebar behavior, and the update and cancellation paths. The native installed window remains pending.

## 2026-11-27 — T-363 Change summary layout

Codex recorded the owner's reference for the task summary in [PR #253](https://github.com/kolotiloff/kotel/pull/253). Show task totals prominently below the final answer, with three file rows and a control to reveal the rest. The card is read-only and appears only when a task has verified file changes, including documentation and other project files.

## 2026-11-27 — T-364 through T-366 Dock label, update actions, notices and response fonts

Codex confirmed that build 118 declares Kotel and an upgraded bundle can still have the original app path and Dock label. Recorded the remaining naming migration. Removed the duplicate roster from Settings and put update notices above the content in the upper-right corner. Added version and update actions to the remote computer menu. Local project folders offer project settings and removal with confirmation. General offers four response fonts with a fixed 14 px sample. T-361 through T-363 define clickable report paths, file actions, work progress and per-task change summaries. The published Dock tile dimensions remain the reference.

## 2026-11-27 — T-338 provider migration, T-364 macOS name and T-368 message time

Codex verified the isolated Claude and Cursor CLI permission behavior with fresh profiles and no model calls. Reconnect retains their existing server names. The macOS signed-install probe passed from stock 117 to public 118 with the same MCP project, computer and both executable entry points. The next-update acceptance now requires the Kotel name in the Dock and application search. The signed upgraded bundle still needs an end-to-end rename and second-update check. Chromium and WebKit passed the chat footer layout, relative time and keyboard copy checks.

## 2026-11-27 — T-367 GitHub README header

Codex paired the current icon with the Kotel name for both GitHub themes. The approved tagline and coordinator explanation sit above the platform downloads.

## 2026-11-27 — T-358 Build 118 publication and GitHub overview

[Kotel 1.0.15](https://github.com/kolotiloff/kotel/releases/tag/v1.0.15-preview.118) is public. [Run 109](https://github.com/kolotiloff/kotel/actions/runs/46073340337) verified the signed upgrade from build 117 on macOS arm64, Windows x64 and ARM64, and Linux x64 and ARM64. The GitHub overview uses the approved Kotel icon, window, Statistics and Network screenshots with fictional data, and links to the five current downloads.

## 2026-11-27 — T-359 Network roster layout

Moved the My network label into its card with the same typography as Connection mode. Grouped the local and remote rows together to remove the extra gap before the first peer. Verified the label and equal spacing for six rows in Chromium and WebKit using fictional data.

## 2026-11-27 — T-357 Kotel icon

The owner approved the white mark on a black tile with a soft highlight and transparent padding for the Dock. The release build uses the same artwork in the Mac bundle, Windows resources and Linux application menu. The visible tile occupies 824 px on the 1024 px master.

## 2026-11-27 — T-356 statistics table hover

The owner requested a preliminary release of the completed functionality after reviewing Settings. Statistics tasks now use the Archive’s 4 px gap instead of stacking transparent 4 px edges.

Reproduced the oversized highlight with the system WKWebView on macOS 26.3.1 using the product stylesheet. The old focus layer changed pixels across a 624 × 402 area. Applying the fill directly to the active row's cells limited the change to 556 × 26 within its 556 × 34 row. All six rows retained their dimensions. Added pointer and keyboard pixel checks to the window suite. Statistics rows had inherited the quiet button hover color. Switched them to the list color and added a light/dark comparison against actual Archive and computer rows.

## 2026-11-27 — T-338, T-346, T-353 and T-355 combined update

Integrated both post-117 branches. An isolated Codex chat retained its project and tool policy across the MCP rename. Verified the Cursor worker guard with the installed CLI. Captured the native Mac window, archive and Network roster with synthetic task data. Kept the local update button and version in the sidebar footer at the owner's request. The [development report](reports/2026-11-27-kotel-combined.md) records the outstanding release gates.

## 2026-11-27 — T-355 task sidebar

Sidebar computer and folder marks share the original 16 px box. Both folder states match the computer drawing bounds. The rounded open front projects beyond the rear wall while the tab stays in place. Network settings now show one connection panel at a time, with a sliding selection. The connected label beside the date turns green after reachability is confirmed. The connection date includes the full month, year and local time. An idle host has no status row. Running and failed starts retain their status. Implemented the three grouping modes using the existing task selection, status and context-menu paths. The two filter icons open the existing project and agent menus. Chromium and WebKit passed the window checks, including grouping, task selection, folder collapse, filters, spacing and connection icons. Captured WebKit screenshots with fictional tasks in each grouping and with the archive filter open. After visual review, moved the archive controls up, separated Clear from Filter, and tightened the folder headings. Verified in a loopback browser preview that the archive heading shares its text edge with its entries. Collapsed computer and project headings display their scoped task totals. Project folder outlines also show whether their rows are expanded.

## 2026-11-27 — T-354 Graphite dark palette

Applied the approved primary, secondary, running and waiting colors at the window theme root. Verified window controls, project and archive views, and update indicators in Chromium and WebKit with fictional data.

## 2026-11-27 — T-343 public channel, T-346 and T-352

[Release 117](https://github.com/kolotiloff/kotel/releases/tag/v1.0.14-preview.117) is published. The signed draft resumed without rebuilding or re-signing after correcting the Mac test harness. Five native updates and the public channel passed in [run 106](https://github.com/kolotiloff/kotel/actions/runs/46039004148). A stock Mac 116 discovered and downloaded 117 through its original channel, the bundle signature passed and 117 reported current.

Post-117 changes include durable, per-attempt context measurements and a shared archive pagination action. At 128 pixels the installed Mac bundle icon and the neighboring bundle icons measured 104 by 104 opaque pixels. Assigning the raw Kotel resource produced 116 by 118. The shell now requests the system-framed bundle image for the Dock. The compact labels use regular weight for roles and collapsed task counts. Computers, tasks and the New Task action share their row hover. New Task uses the shared 4 px vertical and 12 px horizontal row padding. The sidebar controls and statistics periods share the filters’ 8 px gap. Compact task and computer lists keep their 4 px gap. The date is the first item in the conversation and scrolls with the messages. The report closing line uses the same section gap as command summaries.

## 2026-11-27 — T-348 through T-351, post-117 window and packaging

Implemented row transitions and reduced motion, Settings and task model ordering, heading counts, the archive clear placement, the selected Mac divider and non-indexed Mac acceptance directories. Chromium and WebKit exercised actual additions, archive transfer, removal, model selection and both panel layouts. Confirmed the installed Mac bundle path separately from isolated fixture copies.

## 2026-11-27 — T-347 Linux tray artwork

Reused one desktop icon name in the GTK window, GTK tray and installed menu artwork. The desktop entry keeps its identity for existing pins.

## 2026-11-27 — T-345 remote task acceptance

Shortened the pending and unconfirmed labels and removed surrounding quotation marks from the receipt. Added a browser fixture with punctuation in the computer name. Recorded provider steering and context snapshot follow-ups.

## 2026-11-27 — T-343 signed Mac update check

Reproduced the strict signature failure by overlaying 117 on 116. Verified clean extraction in isolation and changed the fixture to replace its bundle as a unit, retaining its original executable path and data checks.

## 2026-11-27 — Codex (T-338 coordinator migration development)

Added the new coordinator name for fresh profiles, legacy profile detection, collision handling and named MCP handshake responses. Tested isolated native Claude and Codex configuration. Cursor CLI preserved worker isolation with the configured environment mapping. Ordinary interactive startup with an unset marker still needs a provider-compatible fix.

## 2026-11-27 — Codex (T-343 patch integration)

Integrated the four window follow-ups and moved New Task above the project selector. Both panel filters share the Settings width rule. Verified project navigation, conversation switching, controls, pictures, update status and window stability in Chromium and WebKit with fictional data. The owner confirmed the fleet has updated to the bridge.

## 2026-11-27 — Codex (T-342 task date and window controls)

Measured a 4 px difference between the Mac project and archive rows. Aligned their controls, extended the caption divider and applied common section spacing to the pane headers. The archive filter row uses its pane background and has no lower divider. Moved the date outside the scroll region and the archive clear action beside its filter. Kept the existing confirmation and history scope. Reduced the task selection fill and kept a distinct softer hover in the sidebar and archive. Both task lists now use the same row padding and 16 px wide-layout outer inset, including while scrollbars are visible. Increased both author-to-message gaps to 8 px. Assigned initial modal focus and fixed repeat clicks on native select popover invokers. Chromium and WebKit verified both filters, heading alignment and fills, date stability across task changes and scrolling, message gaps, modal focus and archive cancellation.

## 2026-11-27 — Codex (T-341 Mac sidebar, access labels and installed icons)

Placed Projects on the second row and added an independent computer sidebar toggle on the native Mac title bar. Chromium and WebKit exercised the caption bridge geometry, keyboard operation and archive independence with fictional tasks. Updated access text and shield styling in both composers, the first live minute, and the pending peer acceptance text. Changed the Mac bundle icon resource, Linux launcher icon and Windows shortcut refresh. Verified the Mac bundle's signature and icon resource. Installed desktop icon refresh still needs observation on each OS.

## 2026-11-27 — Codex (T-340 direct chat and sidebar)

Added the existing message footer to worker replies. The copy action uses the reply's full source text. An expanded progress section and the delivery status stay separate from that text.

Updated the worker brief for owner questions and grouped earlier worker text under the verified reply for the same run. Fixed the peer update hover geometry and the initial archive width. Chromium and WebKit exercised direct pointer entry, keyboard focus, independent resizing, reset, a completed direct reply and live text from the following run. No model was called. The Mac header proposal is available for owner review.

## 2026-11-27 — Codex (T-339 update notices and coordinator label)

The installed Mac returned historical refusals for the two other computers. The window replayed refusals from the previous 24 hours. Chromium and WebKit fixtures now cover opening the window, a live timeout, a new failure and reopening after it. The MCP initialization test covers the same relay chat recovering its process identity and a different chat leaving ownership intact. Four compact Mac header proposals were prepared separately for owner review.

## 2026-11-27 — Codex (T-337 Kotel bridge)

Integrated the T-336 interface and the Kotel pot artwork with a raised lid and widely spaced eyes, branded the window and downloads, retained the installed application identities, and bound release discovery to the original repository ID. Updated the README screenshots from fictional projects and checked the packaged Mac window and the Chromium and WebKit suites. Active local Codex workers can report a measured context snapshot. Claude, Cursor and remote workers retain a neutral ring when only cumulative usage is available.

## 2026-11-27 — Codex (T-336 settings order)

Ordered Settings as General, Project, Agents and Server, and verified the order in the shared preview. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 first-run setup)

Replaced the first-run explanation with an in-window checklist and direct links to setup. The buttons describe their actions, including creating a project, configuring agents, and setting up the network connection. Verified the links and the transition to an enabled New Task composer in Chromium and WebKit, including the narrow layout. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 clear archive button)

Used the compact filled button for Clear Archive and aligned its leading edge with the archive cards. Measured the 28 px button height and shared left edge in the preview. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 expanded efficiency details)

Reduced the leading offset of the details panel, aligned its trailing edge with the model row, and used a speedometer icon. Measured the 16 px offset and 12 px inner insets in the shared preview. Window controls passed in Chromium and WebKit at 1100 px and 600 px. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 task toolbar and footer)

Extended the task toolbar to the right edge and placed Archive below it. Aligned the visible footer edges and measured the laptop update confirmation in the shared preview. Chromium and WebKit checks passed, including the narrow Archive overlay. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 shared insets and pane headers)

Aligned the three workspace header dividers and normalized insets in report cards, efficiency details, menus and outgoing messages. Measured the header, confirmation, table, menu and server settings spacing in the shared preview. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 collapsed rows and context formatting)

Show collapsed computer counts in parentheses, move the task date into the thread, left-align the context details and reduce the lower inset in the Statistics task card. Verified the count and context wording in the open preview. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 statistics rows and context ring)

Extended the Statistics highlight and actions across task and efficiency model rows. Kept date and time on one line, shortened settings headings and gave Efficiency a target icon. Added the two-line context summary and a proportional ring in the shared preview. Production context telemetry is pending. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 statistics task links)

Matched Statistics task and efficiency highlights to computer rows. Aligned the headings above cards and the first fields across settings sections. Unified the standard dialog headers, including Feedback and New Project. Verified the layouts and navigation in Chromium and WebKit. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 settings rows)

Removed model-row dividers and moved the network-name field beside its label at the General selector width. Checked alignment and model search in the live preview in Chromium and WebKit. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 composer labels)

Matched the project, computer and model selectors in a task draft to the regular 13 px model label in a reply. Verified matching typography in the shared preview and the project suite in Chromium and WebKit. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 control heights and row insets)

Replaced the token chart glyph with a neutral ring, matched settings inputs to the standard 28 px controls, and tightened active task rows to the same 4 px vertical inset as computer headings. Archive rows retain 8 px. Recorded the inset examples in UI_STYLE.md. Verified the example settings and task rows in the shared preview and the project suite in Chromium and WebKit. The Go suite passed for composer parity, and the local UI race tests passed with the new assets. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 composer parity)

Matched the draft and reply field padding, focus border and Send arrow. Moved the read-only access label to the left above both fields. Verified matching geometry and icons, shared Add menu and access placement in the loopback preview and the Chromium and WebKit window suite. The release remains on hold. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-336 window audit)

Consolidated button sizes and neutral fills, added the shared path menu to replies, exposed model and access information with a token popover below the composer, used neutral computer icons, refined Copy, removed worker hover timestamps, and highlighted shell command text. Audited chat constraints, sidebar and archive rows, settings, model selection and Statistics. A pending efficiency request now hides old results. Seven window checks passed in Chromium and WebKit, and the Go check suite passed. The ordinary route serves the new layout in the handler test. Native smoke launch remains unverified. The release remains on hold. [PR #233](https://github.com/kolotiloff/kotel/pull/233).

## 2026-11-27 — Codex (T-335 task composer)

Integrated the compact composer with selectors below the field, path insertion from Add, round button highlights and outgoing message copying. Checked draft sizing, searchable model selection, path insertion, message copying and the task start request using fixture responses. The release remains on hold.

## 2026-11-27 — Codex (T-334 message and row spacing)

Balanced outgoing bubble, active task and archive row padding in the existing window preview. Reduced the Send and Stop glyphs within their existing hit areas. The browser check measures the padding and icon sizes and still checks the alignment and width of active task rows. [PR #231](https://github.com/kolotiloff/kotel/pull/231).

## 2026-11-27 — Codex (T-334 efficiency row refinement)

Used an outlined robot icon for Agents and removed the model disclosure arrows. The model label and details advance by one control gap each. Verified the indents, mouse expansion and keyboard collapse in the live preview with Chromium and WebKit. Updated [PR #231](https://github.com/kolotiloff/kotel/pull/231).

## 2026-11-27 — Codex (T-334 statistics dialog)

Moved Statistics to a dedicated footer button and dialog. Reordered Settings to General, Server, Project and Agents, added outline section icons, and reduced both dialog footprints. Aligned the report headings and kept filters fixed while switching or reloading an efficiency report. Reused a compact header and the settings row style, and styled the model picker search and scrollbar spacing. Verified the window suite in Chromium and WebKit, the local UI Go race tests, and the running preview at 1150 and 520 px.

## 2026-11-27 — Codex (T-333 desktop layout activation)

Reproduced the layout difference reported in 1.0.12. The desktop window now activates the approved task layout. The owner cancelled the 1.0.13 release run before publication to bundle the follow-up changes.

## 2026-11-27 — Codex (1.0.12 release)

Published [1.0.12, build 115](https://github.com/kolotiloff/kotel/releases/tag/v1.0.12-preview.115) from `de265537fdea48361593f9efa4a0af86a1c674ea` after merging [PR #228](https://github.com/kolotiloff/kotel/pull/228). All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45927077746) passed, including the public signed upgrade path from 0.99 on five targets. Verified the public tag and all 22 uploaded files. No real agents ran during verification.

## 2026-11-27 — Codex (T-332 completion in the window preview)

Confirmed that a completed task moves from Projects to Archive while its conversation and report stay open. The loopback fixture now advances the task revision after a follow-up, so the displayed archive conversation shows that message immediately. Local and remote continuation tests passed, and the native Mac bridge smoke confirmed reopening keeps the queue without starting a second client.

## 2026-11-27 — Codex (T-326–T-332 final window checks)

Rechecked the shared spacing scale, pane dividers, list and chat alignment, settings, dialogs, and menus in both themes. The same loopback preview was checked at 600, 1100 and 1440 px. All seven window checks passed on Chromium and WebKit. Targeted usage and efficiency tests passed, including partial historical telemetry, reviewed-task rates and remote attribution. The browser checks exercised the project, computer, agent, model and period filters. Real model runs in the installed application remain outside this verification.

## 2026-11-27 — Codex (T-332 settings rows)

Centered settings actions beside their complete text block and let project plugin status text wrap. Replaced the agent model section with a single Models row and Edit button. The picker still shows how many models are enabled and saves the same selection used by both launch paths.

## 2026-11-27 — Codex (T-332 conversation order and alignment)

Compared chat event times as timestamps to keep unread owner notes before later progress. The loopback preview demonstrates the pending and delivered states. Matched standalone command spacing to grouped commands, aligned their icons, removed the visible owner heading, widened the minimum chat gutter, left-aligned Clear archive, and unified the settings content inset.

## 2026-11-27 — Codex (T-332 command labels and timestamps)

Matched tool summaries and command rows to chat typography while keeping group spacing. The fictional preview separates command captions from the shell text. Report and question status lines keep their timestamp in the tooltip; the chat timestamp retains its place above worker messages or below outgoing messages.

## 2026-11-27 — Codex (T-326–T-332 preview and functional audit)

Aligned Projects, Archive and the full conversation title. Added the date below the title, full-width ellipsized cards, a scoped Clear archive action, consistent provider and hardware icons, message time on hover above the worker header and below outgoing messages, and a capped chat column. Placed delivery status and the live usage counter above the pinned composer so it stays put when switching tasks. Added an optional local file with recent task titles and four conversations. Real tool details are display-only. The public fixture and preview usage reports use sample data. Chromium and WebKit verified layout, the anchored composer, filters, task switches and archive controls. The loopback check also expanded a real command. Kept model settings, task launches and coordinator choices in sync. Continued recorded local and remote worker sessions after completion, displayed reported live Codex usage, and checked the efficiency report's reviewed denominator and historical attribution. Installed-window acceptance is pending.

## 2026-11-27 — Codex (T-332 active-task alignment)

Aligned active-task text with its computer name by reusing the heading's icon width and name gap. Kept the full-width selection and added geometry assertions to the browser fixture. Broke down the remaining visual review into separate checks in TASKS.md.

## 2026-11-27 — Codex (T-326 archive cards and general settings)

Put the completion time above the archive title and moved the computer name to the time tooltip. Put the model, duration, and tokens beneath the title, using t. with exact counts in the tooltip. Showed capitalized Today and Yesterday or a calendar date with the time. Matched provider logo sizes and aligned wrapped archive metadata with the card text edge. Indented current-task text inside full-width rows and compacted the General settings inset. Kept the owner composer editable when delivery is temporarily unavailable and preserved the draft when a question arrives. Chromium and WebKit verified archive metadata, panel spacing, a remote note, an answer after the task changed state, and draft retention across a remote disconnect and reconnect. The local UI race tests passed.

## 2026-11-27 — Codex (T-326 panel alignment and settings modal)

Matched the Archive header and filter insets to Projects, aligned the header rows, and joined the Archive dividers to its borders. Moved General, Agents, Project, Server, and Statistics into the existing settings dialog with an internal section list and preserved the active chat behind it. Removed the disclosure arrows from computer rows, keeping the full header interactive. Verified the preview in Chromium and WebKit, including the matched panel geometry, chat retention, and narrow settings layout. The local UI race tests passed.

## 2026-11-27 — Codex (T-326, T-327 window controls and archive)

- Matched the typography of computer and message roles to their names, using muted comma-separated labels. Kept the updater next to the version at the right and matched the three footer glyphs, button sizes and neutral rounded-square hover fills, and used the same 4px gap between update and version in the footer and computer rows. Put a single New Task plus beside the Projects picker and aligned the model picker to the right below the composer. Selecting another task leaves the composer. Removed the chat tab strip, moved the task-list toggle into the window corner, and matched update buttons and task text spacing across the window. Moved planned and attention-needed tasks into the computer groups and reserved the optional right panel for the archive. Extended the sidebar dividers to the panel edges, matched the composer radius to task cards, and limited the computer fill to hover, focus and the drag image. In [PR #228](https://github.com/kolotiloff/kotel/pull/228).

## 2026-11-27 — Codex (T-326 sidebar refinement)

- Refined the resting and hover fills, moved the local version and updater into the footer with matching version typography and a fictional preview offer, and revealed remote update details on hover and keyboard focus. Grouped the former top tabs under the footer gear. Joined chat roles inline, and added a blue insertion line and translucent drag image for computer sorting. Kept the task fill immediate during disclosure and used the same gap between collapsed and expanded groups. In [PR #228](https://github.com/kolotiloff/kotel/pull/228).

## 2026-11-27 — Codex (T-326, T-327)

- Added a subtle resting fill for computer headers, matched computer hover to task and icon-button hover, made task-card horizontal insets equal, and used equal padding around outgoing messages. Chromium and WebKit measured the right task list before and after resizing and verified the matching hover fills.
- Added a direct task composer, the authenticated window action and owner-side delivery. Fixture tests cover duplicate-safe start, question, answer and report locally and across the network, including the older worker's question audience. Chromium and WebKit sent a fictional task to a selected computer and model and showed the simulated reply. The feature stays in [PR #228](https://github.com/kolotiloff/kotel/pull/228) for a later update.

- Restored a gear icon for Settings and made the new-task plus visible at rest.

## 2026-11-27 — Codex (T-326 sidebar preview)

- Started the chosen layout in the real window by emphasizing the local monitor outline without moving the label or changing the online dot. Added a loopback preview using the existing window fixtures. Chromium verified the fixture chat, the identical icon dimensions and alignment, the unchanged online dots and the right panel toggle.
- Moved the chosen layout into the real window assets behind the preview flag. Chromium and WebKit exercised project scope, task opening across projects, gray selection, collapsible computer groups, the full task list, and the narrow layout. Widened spacing around command summaries to the section token and verified that grouped commands still expand.
- Dragged the sidebar divider in Chromium and WebKit. Every title and subtitle kept its left edge as the extra space reduced wrapping.
- Refined compact task spacing, moved the project picker beside the heading, and aligned the desktop browser header rows and dividers. Moved the project name before the task title in the All scope. Chromium and WebKit checked alignment, spacing, selection, project filtering and resizing on the loopback preview in [PR #228](https://github.com/kolotiloff/kotel/pull/228).
- Made computer headers full-width disclosure buttons and removed the dividers between groups. Added independent project and computer filters in Statistics and a local-first computer picker in Agents. Kept efficiency and export beside the Statistics filters as the pane narrows.
- Recorded the live loopback preview as the default workflow for reviewing future window changes.
- Added space below the Projects divider, matched the trailing insets on computer and task rows, and expanded the fictional conversation with multiline messages. Matched the chat roles to the model typography.
- Kept the current header and messages visible until the next conversation is ready. Chromium and WebKit passed the delayed same-project and cross-project requests in the browser regression check.
- Gave each of the seven preview tasks a distinct conversation. Added smooth computer disclosure. Chromium and WebKit verified distinct content, task switching, intermediate and final heights, keyboard disclosure and reduced motion.
- Moved Settings and Feedback to the left of the desktop sidebar footer, used a sliders icon for Settings, and increased the inner padding of both chat role badges. Joined the agent and model with a single space for both roles.
- Replaced the preview chat summary with a centered creation timestamp and matched vertical padding on computer and task rows. Restored computer reordering. Chromium and WebKit checked delayed date changes, padding, header drag with its visible name, icon and version, and keyboard reorder. The preview endpoint passed an order round-trip across projects.
- Matched the two task lists’ hover and selection fills, card insets, and spacing. Verified computed colors and dimensions in Chromium and WebKit in both themes.

## 2026-11-27 — Codex (T-324 and T-325 release)

- Integrated the Statistics project filter and combined task list from [PR #224](https://github.com/kolotiloff/kotel/pull/224) and [PR #226](https://github.com/kolotiloff/kotel/pull/226). The final source passed Chromium, WebKit and the local macOS race suite.
- Published [1.0.11, build 114](https://github.com/kolotiloff/kotel/releases/tag/v1.0.11-preview.114) from `ae5ba1f757d0d1a49139f238fee284fe57dd0de3`. All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45897527560) passed. The release contains 22 files and the public upgrade route offers five signed target packages.

## 2026-11-27 — Codex (T-325 split task list)

- Added the two project groups in the task panel when there is no computer filter. The inactive project supplies a bounded history page through its activity request. Task selection, history and bulk actions use the group's project. Chromium and WebKit fixtures passed for deselection in both columns, shared tasks, older history, bulk action scope, replacing a displayed project and returning to one project. Focused store and HTTP route tests passed.

## 2026-11-26 — Codex (T-324 statistics on tile selection)

- On Statistics, clicking a split computer tile applies both the project and computer to the existing filters. Clicking the already active tile clears only the computer selection. Chromium and WebKit fixtures check one computer across both projects and the return to combined totals.

## 2026-11-26 — Codex (T-323 separated project tiles)

- Replaced the split computer card's tint with two rounded tiles separated by the project picker gap. The left tile carries computer identity, and the right carries update controls and version. Chromium and WebKit exercised matching colors, stable heights, hover, independent selection, the update dialog and single-project behavior.
- Published [1.0.10, build 113](https://github.com/kolotiloff/kotel/releases/tag/v1.0.10-preview.113) from `7810178550ba4caa6ba64553d4312559507ec9d1` via [PR #223](https://github.com/kolotiloff/kotel/pull/223). [Release attempt 2](https://github.com/kolotiloff/kotel/actions/runs/45889431263/attempts/2) passed all four jobs after attempt 1 hit the Linux race suite's time limit. The public channel provides five signed packages and 22 uploaded files.

## 2026-11-26 — Codex (T-320 through T-322 release)

- Published [1.0.9, build 112](https://github.com/kolotiloff/kotel/releases/tag/v1.0.9-preview.112) from `654ba47651e7cfa5d7ae08af2accdee5b8f73e64` via [PR #221](https://github.com/kolotiloff/kotel/pull/221). All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45882901446) passed, including signed update delivery on all five supported targets. The release tag points to the checked revision and has 22 uploaded files.

## 2026-11-26 — Codex (T-321 coordinator label and T-322 update wait)

- Added live local coordinator status to inactive project snapshots and used both displayed projects for the split card's label. Dismissing the update wait dialog leaves the workspace usable, with details available from a status button. The safe restart check reads every project in split storage. Chromium, WebKit and focused Go tests used fixtures.

## 2026-11-26 — Codex (T-319 release)

- Published [1.0.8, build 111](https://github.com/kolotiloff/kotel/releases/tag/v1.0.8-preview.111) from `43535577935cab08cde7c07452b5ca111ff9731f` via [PR #220](https://github.com/kolotiloff/kotel/pull/220). All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45875009911) passed, including delivery of signed updates on all five supported targets. The public release tag matches the checked revision and contains 22 uploaded files.

## 2026-11-26 — Codex (T-320 split sidebar hover)

- Replaced the split sidebar divider with a subtle right-half tint and gave the hovered half a neutral highlight. The shared header and agent area use the same midpoint as selection. The selection stays blue and the card keeps its size.

## 2026-11-26 — Codex (T-319 shared sidebar agent roster)

- Project columns now use one agent roster per computer. Removed the folder-based replacement of agent rows. Chromium and WebKit checks covered a peer without a configured project folder, a VPS without agents, and project activity arriving after the agent list.

## 2026-11-26 — Codex (T-317–T-318 release)

- Published [1.0.7, build 110](https://github.com/kolotiloff/kotel/releases/tag/v1.0.7-preview.110) from `c71dffead7df31e42dcd28517dc59f2348a07f32` with [PR #217](https://github.com/kolotiloff/kotel/pull/217) and [PR #218](https://github.com/kolotiloff/kotel/pull/218). All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45869548677) passed, including the public upgrade path from 0.99 for all five targets. The latest tag points to the checked revision and has 22 uploaded files.

## 2026-11-26 — Codex (T-318 project computer selection)

- Filled the selected sidebar card or its selected half without changing row geometry. Clicks on either side of the shared header select that project's computer. The project split and computer-switch regressions passed in Chromium and WebKit with fictional data. Publication stays on hold.

## 2026-11-26 — Codex (T-317 split sidebar spacing)

- Removed the redundant vertical padding inside split agent columns. Long collapsed labels stay on one line. The existing project split test now verifies stable card heights and a wider sidebar, alongside expansion of parallel task details. Chromium and WebKit passed.

## 2026-11-26 — Codex (T-314–T-316 release)

- Published [1.0.6, build 109](https://github.com/kolotiloff/kotel/releases/tag/v1.0.6-preview.109) from `829a0567fc5bee4c965c354d2104e8872de2f178` via [PR #215](https://github.com/kolotiloff/kotel/pull/215) after the [eight client checks](https://github.com/kolotiloff/kotel/actions/runs/45841685798) passed. The [four release jobs](https://github.com/kolotiloff/kotel/actions/runs/45848162519) verified the public upgrade route on five platforms.
- The published 1.0.5 Mac client found and downloaded 1.0.6. The isolated desktop upgrade retained both projects and reproduced their separate and combined totals and exports. Both project databases passed integrity checks.

## 2026-11-26 — Codex (T-314–T-316 integration)

- Combined the update indicator, picture viewer controls and split project sidebar for 1.0.6 build 109.
- The Windows check exposed a database lock while reading task status during worker output. TaskByID now reads the task and its open question in one read-only snapshot. A held-writer regression reproduced SQLITE_BUSY with the previous code.

## 2026-11-26 — Codex (T-316 project sidebar)

- Added the split sidebar for two selected projects and a project filter in Statistics. One computer card contains both agent columns, and the window keeps one active conversation. Model comparison preserves per-project cohorts, and a combined JSON export identifies each task's project.
- Chromium and WebKit exercise the actual window assets with fictional responses. Go fixtures verify the two-project totals, activity, comparison and export, including exclusion of a third project and atomic publication when a selected project cannot be read.
## 2026-11-26 — Codex (T-315 picture viewer)

- The Mac native drag region covered the viewer's close button. The page now suspends native window dragging while a modal is open and restores it when the last modal closes. The viewer copies the selected picture as a full-size PNG, independently of zoom or position, and shows the result inside the viewer. D-220.
- The Chromium fixture verifies the title-bar bridge, both ways of closing the viewer, the copied dimensions and pixels, and recovery from a clipboard refusal. The focused `internal/localui` race check passed on Apple Silicon. The fixture uses a simulated clipboard writer.
## 2026-11-26 — Codex (T-314 update indicator)

- Centered the circular update arrow on local and remote computer cards. On macOS, switch from the download glyph to the circular arrow throughout the active update and keep the progress dialog open on backdrop clicks. A failed attempt restores the download glyph when the release is still offered. Chrome reproduces both visual defects with the released assets. Chrome and WebKit check the fixed behavior with simulated macOS updater callbacks. See D-219.

## 2026-11-26 — Codex (T-309–T-313 release)

- Merged [PR #210](https://github.com/kolotiloff/kotel/pull/210) with a source tree identical to the verified PR head. Published [1.0.5, build 108](https://github.com/kolotiloff/kotel/releases/tag/v1.0.5-preview.108) from `4c3c685df2d9e3aa2502deb858b6343c6452294e`. All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45711532504) passed, including the signed public update channel on five targets.
- The published Apple Silicon 1.0.4 client found and downloaded the signed 1.0.5 package. The desktop bridge restarted the isolated background client with the published binary and preserved two projects' history and usage. Project-specific JSON exports, reopening the window and integrity checks passed.

## 2026-11-26 — Codex (T-311 export verification)

- The write-contention fixture now gives each export its own original three-second deadline while the writer remains held through all requests. The missing-project check must return before its deadline too. GitHub runners exceeded the original single deadline shared by the whole sequence.

## 2026-11-25 — Codex (T-309–T-313 integration)

- Combined pending task menu, computer row and statistics changes on `codex/t309-t313-release-108` for the 1.0.5/108 candidate.

## 2026-11-25 — Codex (T-313 task counts and update preflight)

- Show the group task count on the same baseline and in the same type as the model, using the existing localized task count. Chromium and WebKit fixtures verify the label, spacing, and disclosure.
- A signed copy of the published 1.0.4 binary created two isolated projects. The local build 108 restarted that background client from the desktop bridge, preserved legacy task history and usage, reopened the window, and exported each project separately. Both project databases passed SQLite integrity checks. This exercised the client handoff only, without a public 1.0.5 update or a real workspace. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-313 statistics toolbar)

- Kept period, agent and model filters together on the left. Added right-aligned chart and upward export icon buttons with tooltips and keyboard labels. Used the same vertical spacing on both sides of the tab divider and balanced the rules between efficiency groups. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-313 expanded efficiency panel)

- Applied the outgoing message background, radius and padding to the expanded model details. Group headings and summary rows retain their plain surface. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-313 efficiency presentation)

- Show exact fractions on hover or keyboard focus. Use a single background, rules between groups and an indented breakdown. Chromium and WebKit fixtures cover both ways of revealing the counts. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-313 efficiency details)

- Renamed the control to Efficiency. Added rounded acceptance percentages and kept the exact fractions beside them. Moved the disclosure arrow before the model and aligned the detailed numbers in a table with a plain description of the 90% threshold. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-313 comparison layout)

- Renamed the control to Model comparison and separated the summary from row details. The initial table has acceptance counts and medians. Group headings identify comparable work. Chromium and WebKit fixtures verified row disclosure and filter behavior. [PR #209](https://github.com/kolotiloff/kotel/pull/209).

## 2026-11-25 — Codex (T-312 and T-313)

- Added optional assignment labels, review, replacement lineage and per-attempt observations. Added on-demand model comparison and the same analysis to the JSON export. Fixtures cover a legacy project upgraded without analytics tables, optional MCP fields, replayed attempts and one retry split across computers and models. D-218 gives the comparison and compatibility rules.

## 2026-11-25 — Codex (T-311)

- Added a JSON export to Statistics using the current filters. An independent read-only connection streams the project's known task records to one local file. A fixture exported 1,501 records under an active SQLite writer in legacy and split storage. Chromium and WebKit fixtures exercised the export controls. D-218 records the next stages for review, lineage and comparison by model.

## 2026-11-25 — Codex (T-309)

- Removed the unavailable Remove from list item from task menus. The window fixture covers a task that can be stopped, a shared task with no available action, and removable local and shared tasks.

## 2026-11-25 — Codex (T-310)

- Implemented the approved expanded computer row. Running rows show the agent name, followed by the model when reported, then a comma and gray elapsed time. The window fixture covers missing model data, a model arriving while the group is open, and the inline timer. [PR #207](https://github.com/kolotiloff/kotel/pull/207).

## 2026-11-25 — Codex (1.0.4 release, T-304, T-306–T-308)

- Combined [PR #202](https://github.com/kolotiloff/kotel/pull/202) and [PR #204](https://github.com/kolotiloff/kotel/pull/204). The full Go check and all six window fixture scripts passed on the integrated source in Chromium and WebKit.
- Published [1.0.4, build 107](https://github.com/kolotiloff/kotel/releases/tag/v1.0.4-preview.107) from `4822cfd` with 22 assets. All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45626722653) passed, including the signed upgrade check on all five targets.

## 2026-11-25 — Codex (T-308)

- Separated authenticated contact from agent report freshness on the broker and in the window. Kept presence reads independent of other SQLite writers. A current worker report takes precedence over a queued launch in the task views for that executor and task ID. [PR #204](https://github.com/kolotiloff/kotel/pull/204).

## 2026-11-25 — Codex (T-307)

- Aligned computer names and roles on a shared baseline, and centered the version and icon viewports. Matched the monitor, role and update glyph sizes. The browser fixtures cover alignment, online and offline markers, and updates on local and remote cards. [PR #202](https://github.com/kolotiloff/kotel/pull/202).

## 2026-11-25 — Codex (T-306)

- Added the short yellow waiting label to expanded computer-card rows. Kept both roles on the heading line, with a short label and an icon fallback. The existing computer-card PR carries these changes and the idle-agent style.

## 2026-11-25 — Codex (T-305)

- Refreshed the English task window in both themes, statistics, and first-launch screenshots from the 1.0.3 assets with fictional data. Updated the public overview and its setup, task, network and update instructions against the published release.

## 2026-11-25 — Codex (1.0.3 release, T-296–T-299 and T-301–T-303)

- Merged the seven fixes in [PR #200](https://github.com/kolotiloff/kotel/pull/200) as `bb9afce`. All eight [client jobs](https://github.com/kolotiloff/kotel/actions/runs/45570210886) passed, including the final task stop fixture in Chromium and WebKit.
- Published [1.0.3, build 106](https://github.com/kolotiloff/kotel/releases/tag/v1.0.3-preview.106) with 22 assets. All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45572340945) passed. Independently verified the public upgrade route, signatures, archive hashes and source revision for macOS ARM64 and both architectures of Windows and Linux.

## 2026-11-25 — Codex (T-303)

- Replaced the composer actions and task context menu actions with the stop status while the request is pending. The context menu keeps up with broker acknowledgement even when the task list retains the original row. Added local, remote and refusal cases to the browser fixture.

## 2026-11-25 — Codex (T-304)

- Applied the muted text color to idle agent rows. Grouped the server and project coordinator roles with a comma, keeping them inline when the actual text and update controls fit. The window fixture narrows and widens the sidebar and verifies that the next refresh preserves the card.

## 2026-11-25 — Codex (T-301, T-302)

- Replaced the write-locking idle computer lookup in coordinator `wait` with read-only snapshots. Tested a ready report during a concurrent SQLite write and project isolation in split storage. The writer-held delivery probe improved from about 1.27 seconds to 0.23 seconds.
- Implemented the owner's selected computer-card disclosure. It lists each active task and keeps its state and keyboard focus when the card redraws.

## 2026-11-25 — Codex (T-300)

- Confirmed with both macOS Codex binaries that an isolated App Server can start a new turn in the same chat through `codex queue --resume`, using simulated model responses. A second probe without shared server access returned a warning and left the chat idle. The owner closed T-300 after the current desktop setup did not expose the expected control socket. Recorded D-208.

## 2026-11-25 — Codex (T-298, T-299)

- The owner reported that update cancellation never appeared. The owner's event journal showed a request queued for five minutes. Reproduced and fixed a separate failure mode where a stale roster hid the cancel control for a confirmed queued request. Tests cover window rendering and exact delivery to the queued receiver.
- Added seven-day cleanup for generated helper logs, keeping the active outputs and most recent useful diagnostics. T-300 records the owner's requirement to resume a finished Codex turn after sustained worker inactivity. A reminder for an already active wait is insufficient.

## 2026-11-25 — Codex (T-296, T-297)

- Reproduced the success notice appearing alongside the old installation spinner. Reconciled the update reply and shared watch by request ID so the notice, version and control advance together. The WebKit and Chromium fixture covers out-of-order success and failure, a distinct queued request, and cancellation before the installer starts.
- Show the full reason as a tooltip only when the notification actually clips it. The three-notice limit and the existing footer layout still apply.

## 2026-11-25 — Codex (1.0.2 release, T-290–T-295)

- Merged [PR #198](https://github.com/kolotiloff/kotel/pull/198) as `41dc97c` after all required checks passed. All eight [client jobs](https://github.com/kolotiloff/kotel/actions/runs/45519001699) completed successfully. The release also incorporates the verified 1.0.1 record from #197.
- Published [1.0.2, build 105](https://github.com/kolotiloff/kotel/releases/tag/v1.0.2-preview.105) with 22 assets. All five signed public update targets passed independent verification. The [post-publication job](https://github.com/kolotiloff/kotel/actions/runs/45521441937/attempts/2) passed on its own retry after a GitHub API rate limit.

## 2026-11-25 — Codex (T-292)

- Implemented the approved red offline cross. The cross and online dot share an 8 by 8 px footprint and position. The gap to the computer name follows the approved mockup. [PR #198](https://github.com/kolotiloff/kotel/pull/198).

## 2026-11-25 — Codex (T-295)

- Reviewed window tooltip wording. Gave the cancel-update control a short action label and exposed its status separately. Normalized update, server and task hover text in both dictionaries. [PR #198](https://github.com/kolotiloff/kotel/pull/198).

## 2026-11-25 — Codex (T-290, T-291)

- Added Codex command observations and a project-scoped advisory for unexplained silence. Kept the existing completed-turn exit warning. Added Stop the task to eligible rows with the composer stop guard.
- Used the download arrow with tray in the local and remote update controls. [PR #198](https://github.com/kolotiloff/kotel/pull/198).

## 2026-11-25 — Codex (1.0.1 release)

- Published [1.0.1, build 104](https://github.com/kolotiloff/kotel/releases/tag/v1.0.1-preview.104) from `f2f6f4c` after all eight [main checks](https://github.com/kolotiloff/kotel/actions/runs/45497895256/attempts/2) passed. The first Linux run with Go 1.22 timed out waiting for the command socket in four fixture tests. The targeted retry passed on the same revision. All four [release jobs](https://github.com/kolotiloff/kotel/actions/runs/45504161598) passed, including signed upgrade verification for all five targets. Verified 22 uploaded release assets.

## 2026-11-25 — Codex (T-291)

- Recorded a future task-list context menu action for tasks whose existing chat stop action is available. The action targets the clicked row and uses the shared pending-stop guard.

## 2026-11-25 — Codex (T-290)

- Recorded the worker diagnostics follow-up after a report of delayed exit on Windows. Confirmed the existing `worker_still_running` advisory requires a completed CLI turn and a verified live worker process. The reported run's CLI events remain unverified.

## 2026-11-25 — Codex (T-289)

- Integrated PRs #192–195 for the next release. Fixed three update state regressions involving equal display versions, an absent requester, and successive requests for one computer. See the [release audit](reports/2026-11-25-t289-release-audit.md) for validation and live acceptance status.

## 2026-11-25 — Codex (T-292, T-293, T-294)

- Refined computer cards in both themes and changed the Mac menu bar click behavior. Verified the cards in Chromium and WebKit and built the native Mac application. Live menu bar clicks remain unverified.
- Updated [PR #198](https://github.com/kolotiloff/kotel/pull/198) with a larger green dot at the lower right of the monitor, a wider gap before the name, and muted names with crossed monitors for offline computers.
- Added a pending update cancellation indicator with redraw, reopening and lost response coverage. A three-computer fixture checks repeated submission and receiver confirmation. Branch `codex/t292-computer-card-headers`.

## 2026-11-25 — Codex (T-285)

- Added Planned to the task sidebar for tasks awaiting their first run. Remote executors report queuing on acceptance and confirm the first observed worker process. Shared task snapshots preserve the phase and an available resource name.
- Checked the transition with two fixture computers in single and split storage. Chromium and WebKit exercise selecting a task while queued and moving it to Active when it starts.

## 2026-11-24 — Codex (T-287)

- Bounded the receiver's pre-installation wait and added broker notifications for sidebar update controls. Verified the five-minute boundary, installer protection and cancellation by another observer on a three-computer loopback network.
- Added a browser check for the download arrow, the rotating circular arrow and red cancel cross, the reduced-motion setting, the installation indicator, and the yellow coordinator-wait status. Captured fictional sidebar and task cards in WebKit. These changes are for the next release.

## 2026-11-24 — Codex (T-283, T-284, T-286)

- Published [1.0](https://github.com/kolotiloff/kotel/releases/tag/v1.0.0-preview.103) with 22 assets. All four jobs in the [release workflow](https://github.com/kolotiloff/kotel/actions/runs/45459724676) passed. The shipping 0.99 and 0.101 Mac programs each found and downloaded signed build 103 from the public list. The owner’s Mac staged it without an installation or restart.
- After the release, marked the local computer with a thin neutral stripe independent of selection and online state. WebKit computer switching and control checks passed, including light and dark at 600 and 1100 pixels. Added T-285 for the planned task section.

## 2026-11-24 — Codex (T-288)

- The task window sends one stop request and keeps its button disabled while waiting. The task view distinguishes a stop request still queued locally from one accepted by the broker. The receiver’s confirmed outcome determines the final status.
- The network fixture covers queuing, broker acceptance and final cancellation. The split-storage fixture covers reopening with a pending stop and notifying the correct project after delivery. The Chromium and WebKit controls checks exercise repeated Escape presses during the wait.

## 2026-11-24 — Codex (T-284)

- Prepared public version 1.0 after 0.102 reproduced the legacy discovery issue. The package and tag retain the signed format understood by 0.99 and the ordered updater in 0.101.

## 2026-11-24 — Codex (T-283)

- Confirmed the 0.99 check still returned current in an isolated home. The corrected finder staged signed build 101 on the owner’s Mac. Added independent public release checks for all five platform routes and an optional, reversible archive step for blocking discovery manifests.

## 2026-11-24 — Codex (T-281)

- Computer cards show the agent name and its status while the worker has yet to report a model. Once the reported model arrives, it appears beside the name. A comma precedes the status in both cases. Verified in Chromium and WebKit with fictional local and remote tasks.

## 2026-11-24 — Codex (T-282)

- Reproduced the false current-version result from the installed 0.99 binary. The GitHub response listed builds 99, 98, and 100 in that order. Select by numeric preview build and require a signed version matching its tag. The updater race tests passed, and the patched 0.99 test binary found the real signed 0.100 in a separate home directory. Also verified the signature on the direct Mac download. The published 0.100 binaries predate this updater fix.
- Published [0.101](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.101) from `e84576b`. GitHub cancelled the signing job before it received an ARM runner; the [second attempt](https://github.com/kolotiloff/kotel/actions/runs/45437843015/attempts/2) succeeded. Verified 22 uploaded assets and all five update sets (signatures, hashes, sizes and source revision). The live response put builds 99 and 98 before 101. The original 0.99 check still reported itself current, and the patched test binary found 0.101. No live upgrade was performed.

## 2026-11-24 — Codex (T-280)

- Confirmed the affected computer still reported 0.99 and a machine-wide queued update. Added safe version reconciliation and a coordinator cancellation tied to the queued request ID. Verified the two-computer and split-store scenarios with fixture data.
- `scripts/check.sh` and cross-build checks passed locally. Recorded T-281 for a future release, covering every provider in the computer sidebar.
- Published [0.100](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.100) from `8ca1dfe` in [workflow 45428605429](https://github.com/kolotiloff/kotel/actions/runs/45428605429). Verified the Latest designation, all 22 uploaded assets, and all five signed update sets (signatures, revision, hashes, sizes). No live update was performed.

## 2026-11-24 — Claude Code (T-278, T-279)

- T-278 (D-192): the VPS card listed finished tasks sent to ПК-2 in the earlier network, because «host» named ПК-2 then and names the VPS now. Tasks whose broker is not the current network no longer match any current computer in the window, its filter and cleanup, the shared list and the usage page. T-279: choosing a computer waits for the program's list instead of flashing an empty one; new `scripts/check-window-computer-switch.cjs`. Not released.

## 2026-11-24 — Claude Code (0.98 release)

- Published [0.98](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.98) from `1fac081` with T-268 to T-277. Verified 22 assets and all five signed update sets (signature, version, source SHA, archive hash and length). Before the merge, the WebKit window checks on PR #183 failed four times on test-environment issues, fixed in the test scripts only: the picture fixture now serves PNG and lets `blob:` loads through, the settings read is awaited from before the click, the action group is reopened after a lost click, and cancelled requests while the switch check leaves the page are expected. No installed-app or VPS upgrade was performed.

## 2026-11-24 — Claude Code (T-277)

- Automatic updates: a switch in the program settings of each computer (D-191). Windows and Linux clients look for a release every 30 minutes and queue their own update once per release. Mac and the update marks are open in Q-031. Go tests and the Chromium window check pass.

## 2026-11-24 — Claude Code (T-272 to T-276)

- T-272: the update's work count now uses state indexes; a query-plan test fails with the old query. T-273: found why the computer order was lost after updates (a refused report drops the lasting id for a while) and kept a peer-to-computer map in the order file. T-274: readable model names in the statistics filter. T-275: a hidden window no longer redraws timers or polls statistics, and polls the network once a minute. T-276: replaced «·» separators. Window checks pass in Chromium; WebKit runs in CI.

## 2026-11-24 — Claude Code (T-268 to T-271)

- Finished the picture viewer from the draft kept after 0.97 and added the English texts it lacked. On the owner's screenshots: statistics filters now share one height and start at the left, the project page is split into cards, and the computer chip is removed because the highlighted card already shows the choice (D-189). New `scripts/check-window-pictures.cjs` covers the viewer and a chosen computer that leaves the list.

## 2026-11-23 — Claude Code (0.97 release)

- Published [0.97](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.97) from `5de88fc` with T-264 to T-267. Verified 22 assets and all five signed update sets (signature, version, source SHA, archive hash and length). The owner moved the picture viewer (T-268) to the next release. No installed-app or VPS upgrade was performed.

## 2026-11-23 — Claude Code (T-264, CI of PR #182)

- On PR #182 the window-controls job was cancelled at its 10-minute limit while apt installed the browser system packages (9.5 minutes). Raised that job's limit to 20 minutes. The macOS / Go 1.22.2 job in the same run never got a runner and was cancelled after 15 minutes of waiting; the push reruns it. Nothing in the product changed.

## 2026-11-23 — Claude Code (T-267)

- Reviewed PR #176 (0.95). Fixed an inbox stall on a network message without a task route, a resource held by a task whose start failed half-way, a client that would not start after a failed storage activation, and a launch reported as failed after it was recorded (D-188). Three tests that asserted the stall now assert the skip; new tests cover the rest and fail on the old code.

## 2026-11-23 — Claude Code (T-266)

- Measured the jumps with `scripts/check-window-stability.cjs`: statistics collapsed from 1198 to 548 px on every computer, period or project choice, and the task list collapsed on a project switch. Both now keep their data until the new data arrives (D-187). The check runs in CI.

## 2026-11-23 — Claude Code (T-265)

- The welcome flashed on a project switch because the window drew the project before choosing its top task. It now chooses first and shows a delayed spinner while loading. The welcome is limited to the first run (D-186). Added `scripts/check-window-switch.cjs` to CI.

## 2026-11-23 — Claude Code (T-264)

- Reviewed the 0.96 release and the code of T-262 and T-263; no defects found in the product changes. Found why the 0.96 checks on `main` and PR #180 failed: the `core` race suite exceeds the 10-minute limit, and the Mac package check raced project storage preparation. Raised the limits and made the check wait for readiness. `TestTaskOutputIsReadToTheEnd` remains a known `SQLITE_BUSY` flake.

## 2026-11-23 — Codex (0.96 release)

- Published [0.96](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.96) from `b28a5cb` with T-262 and T-263. Verified all five signed update sets, 22 assets, the release tag and the VPS installer syntax. The Linux test timeout and signing runner queue required two separate job retries. No installed-app or VPS upgrade was performed.

## 2026-11-23 — Codex (T-263)

- Closed the window revision cancellation path that can abandon a read and added recovery for SQLite 517. Confirmed the existing project and task remain visible when migration is deferred. Chromium and WebKit exercised a failed first view and recovery. The production Mac still runs the released build.

## 2026-11-23 — Codex (T-262)

- Reproduced `SQLITE_BUSY_SNAPSHOT` and missing mailbox entries under concurrent sends on the 0.95 broker. Acquired the writer lock at the start of broker transactions. The regression covers concurrent sends and duplicate operation IDs. Full macOS checks passed.
- The owner restored the VPS with the released installer. Diagnosed persistent local 517 errors on Mac and verified the original projects, task history and network computers returned after a normal restart. T-263 tracks this separate client problem.

## 2026-11-23 — Codex (T-258, first stage)

- Added checked, project-scoped SQLite history snapshots. The read-only source stays usable, and a destination is published only after the copy succeeds. Documented the migration and delivery contracts that have to land before live project files replace the shared queue.

## 2026-11-22 — Codex (0.94 release)

- Published [0.94](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.94) from `d0e3a4e` and verified the five signed update sets. Corrected the browser regression test to read computed padding and color inside the page before returning simple values. Both browsers passed.

## 2026-11-22 — Codex (0.94 candidate)

- Combined the window update handoff, remote duration estimates, coordinator attribution and Codex exit-delay notice for release from main.

## 2026-11-22 — Codex (T-249)

- Added a coordinator event for the observed delay between Codex completing a turn and its process exiting. Checked that a waiting coordinator receives the event, a remote worker forwards it, and a subsequently verified exit still publishes its report. No live Windows or model test.

## 2026-11-22 — Codex (T-248)

- Record each coordinator's provider and optional model on follow-ups, answers and notes, including remote delivery. Show remote continuation text in the task history. Test coordinator changes, delivery to both computers and the label for older messages.

## 2026-11-22 — Codex (T-247)

- Added a marked estimate to statistics records with received remote progress and a terminal outcome but no exact worker duration. Date and duration views now include timed tasks without token usage. The regression fixture exercises a three-hour remote task and the precedence of an exact duration.

## 2026-11-22 — Codex (T-240)

- Added a local window handoff after remote Windows/Linux updates. The window waits for the background client and checks the installed file against the signed update before reopening. Automated checks use a fixture. Native desktop acceptance is still pending.
- Updated the Windows restart and installed-window launch flags to suppress the console window while allowing the desktop window to open.

## 2026-11-22 — Codex (T-246)

- Added inset space to the statistics sort buttons and kept the labels in their original positions. The browser check covers symmetric insets and hover feedback for all three columns, and verifies both sort directions.

## 2026-11-22 — Codex (T-245 follow-up)

- Captured new English screenshots for the public README and download guide. Both themes show Claude Code, Codex and Cursor with fictional tasks. Also captured the English statistics table and welcome screen.

## 2026-11-22 — Codex (T-241 to T-245)

- Published [0.93](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.93) from `efd0e83` and verified the five manifest signatures and archive digests.

## 2026-11-22 — Codex (T-245)

- Combined T-241 to T-244 for 0.93 and refreshed the public README and four screenshots. The screenshot review caught an existing outgoing-avatar style that hid the assigning agent icon; removed it and checked that the icon is visible.

## 2026-11-22 — Codex (T-243 and T-244)

- Record the assigning chat's agent and optional model with the original task, including its remote mirror. Reuse the worker agent icon in the coordinator header. Use the generic coordinator label when no author information is recorded.
- Added drag-and-drop and keyboard reordering for computer cards, saved in the local window.

## 2026-11-22 — Codex (T-242)

- Confirmed that the affected run had a saved report and an overload diagnostic. Updated the Codex worker parser and the window. Fake workers cover reconnect followed by success and exit zero without confirmed completion. The browser fixture checks the message for old saved failures.

## 2026-11-22 — Codex (T-241)

- Added duration and sortable date, duration and token headers to statistics. The store ranks the selected period before limiting the displayed list. A remote task uses the executing computer's elapsed time.
- Regression checks cover all six orders, time-only tasks, the worker's duration reaching the assigning computer and visible sorting controls at desktop and compact widths.

## 2026-11-21 — Codex (T-237 to T-239)

- Published [0.92](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.92) from `644d7b8` and verified the five manifest signatures and archive digests.

## 2026-11-20 — Codex (T-239)

- Added the local computer's coordinator label for the selected project. The label follows the live chat serving the role, including after a relay replacement.

## 2026-11-20 — Codex (T-238)

- Matched computer names and task titles in the list and statistics. Reused the section heading for confirmations and system text for project instructions.

## 2026-11-20 — Codex (T-237)

- Used the same inline placement for the sidebar waiting label and running duration. Applied the waiting color to the entire waiting agent row and removed the waiting dot in the task list.

## 2026-11-20 — Codex (T-235 and T-236)

- Published [0.91](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.91) from `e49c54f` and verified all five signed update manifests and archives.

## 2026-11-20 — Codex (T-236)

- Kept running work blue when another task for the agent waits, counted both tasks, and delivered worker model reports to the assigning computer.

## 2026-11-20 — Codex (T-235)

- Matched the sidebar activity label to the task list's blue and removed its animation.

## 2026-11-20 — Codex (T-234)

- Made the sidebar agent rows and task card text the same size. Put the muted running duration after a comma, with no background.
- Published [0.90](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.90) from `cd92102` and verified all five signed update manifests and archives.

## 2026-11-20 — Codex (T-229 to T-233)

- Published [0.89](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.89) from `8ff9acc` and verified all five signed update manifests and archives.

## 2026-11-20 — Codex (T-233)

- Reduced the chat body and input to 14 px regular text and kept a 21 px line height. Checked both at wide and narrow window widths.

## 2026-11-20 — Codex (T-232)

- Stopped older command-group timers when a newer worker action arrives. Made command-group headings muted and used a neutral sweep on the live label. The first 0.89 build was cancelled before publishing.

## 2026-11-20 — Codex (T-231)

- Aligned the task header and known sidebar activity with the list, and updated running durations even with no new messages. The Chromium fixture passed with an older conversation response and stale remote presence. Included in [PR #147](https://github.com/kolotiloff/kotel/pull/147).

## 2026-11-20 — Codex (T-230)

- Reconciled the computer card and coordinator roster with the confirmed update reply. The two-computer fixture checks that the update notice and card agree while the broker still reports the earlier version.

## 2026-11-20 — Codex (T-229)

- Added a blue sweep to running agent labels in the computer list. The elapsed time uses a soft blue background and sits beside the label. The window fixture covers running, waiting, idle and reduced-motion states.

## 2026-11-20 — Codex (T-226 to T-228)

- Combined the command group status, on-demand agent versions and separate amber update arrow for 0.88.
- Published [0.88](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.88) from `d81bbc4` and verified all five signed manifests.

## 2026-11-20 — Codex (T-223 to T-225)

- Combined session timestamps, queued owner notes for remote workers and readable action labels for 0.87. Unified the window fixture so it exercises all three changes together.
- Published [0.87](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.87) from `7fd6c19` and verified all five signed manifests.

## 2026-11-19 — Codex (T-222)

- Refreshed the README and About, platform download and first-open steps, coordinator and network setup, and the update guide. Captured current light, dark and first-launch screenshots from fictional browser fixtures using the 0.86 window assets.

## 2026-11-19 — Codex (T-215–T-221 release)

- Published [0.86](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.86) from `55e31e2b54d01cad088c2675786b1f1879e81b82` in [run 44499053023](https://github.com/kolotiloff/kotel/actions/runs/44499053023). GitHub uploaded all 22 assets. Verified the five update manifests against the app’s public key and matched their revisions and archive sizes.

## 2026-11-19 — Codex (T-220, T-221)

- Stopped the 0.86 run before publication to fix clipped computer names. The chat and task header now reuse the task list model formatter. Both regressions are covered by fictional browser fixtures.

## 2026-11-19 — Codex (T-219)

- Increased the window typography with existing font families. Used Chromium to check window controls and capture both themes on fictional task data.

## 2026-11-19 — Codex (T-218)

- Moved the connected server card action beside the connection details. Added it to [PR #132](https://github.com/kolotiloff/kotel/pull/132) for the 0.86 preview requested by the owner.

## 2026-11-19 — Codex (T-215–T-217)

- Implemented the two statistics formats as one, the finished task wording and the approved B1 layout for local and remote computers. Shared tasks provide optional model and start metadata with fallback for brokers that explicitly reject the new fields. Verified the UI using fictional data in Chromium. Ready for review; no release.

## 2026-11-19 — Claude Code (T-215)

- Owner asked for the open tasks and the last release: 0.85 is published (PR #130). Recorded T-215 from the owner's screenshot: the statistics task rows get one format in both tabs; T-216: «Работал» instead of «Готово за» in finished task rows; T-217: model and busy time in the left panel (owner chose «В1» from mockups: model grey, time at the right edge). No code changed.

## 2026-11-18 — Claude Code (T-198)

- Owner answered Q-030 (b): D-147, T-205. The cause was `Wait` waiting for the error output a leftover child inherited; now limited after the exit. Also T-212, T-209, and parts of T-211 and T-208. Owner: release when done, don't wait.
- T-207: connecting an agent stored the file its command link pointed at, so the Mac kept the old Codex after `codex update`; the link is now stored, and old rows switch to a known link that still points at the stored file. T-214: statistics default to the latest tasks; no repeated heading. Q-030 asked again (needed for T-205).
- T-204, T-203 and T-210 fixed on the branch (stale update flag on the coordinator; stall limit instead of a total limit for update downloads; long op id of a window answer over the network). T-213 done on the branch: `update-find`; the Mac only looks in the background and downloads on the button.
- Read the Mac feedback export of 11-18 (50 remarks; new since 11-16: nine). Recorded T-204 to T-212; the worker Claude percent remark joins T-191. The Mac could not fetch 0.84 on a 33 KB/s link: T-203.
- Released [0.84](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.84) from `5d04fd6` via PR #129 (release run 44349253768, third attempt: the first two got no Mac runner); 22 assets, five update feeds and the Linux x64 checksum checked.
- T-202: task rows show the model after the status; the computer name stays (owner's choice).
- T-201: statistics by agent and model; the model counts only tasks known here, since other computers report per agent.
- T-200: the owner's Mac listed its paused agents in the left panel; this computer's card now leaves them out like the other computers do.
- Released [0.83](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.83) from `1ab2415` via PR #127 (release run 44332389459); 22 assets, five update feeds and the Linux x64 checksum checked.
- Owner asked to do the nearest tasks too: T-197 statistics sort, T-184 tray (Windows, Linux, Mac), T-199 Mac update dialog (Sparkle user driver). Linux tray tried under Xvfb with stalonetray.
- Checked the 0.82 release (run, 22 assets). Owner asked for one layout of the computer cards: dot before the name, version top right, update bottom right, also for this computer. Done on `claude/eager-volta-6sbjsa`; checked in Chromium with fictional data.

## 2026-11-18 — Codex (T-192, T-193, T-195, T-196)

- Prepared the next preview: GPT-6.2 Codex starter models including Sol Low, one model list per provider on the coordinator computer, project menu stability and early worker presence.
- The owner chose central lists instead of a remote settings command. Released [0.82](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.82) from `f1f5c6132a4b24f4792791b3c8a5969d6ee1d420`, [run](https://github.com/kolotiloff/kotel/actions/runs/44295419912). All 22 published assets checked including five signed updates. Full local, browser and [PR CI](https://github.com/kolotiloff/kotel/actions/runs/44293474608) checks passed.

## 2026-11-17 — Claude Code (T-194)

- Logo at the top of the README; `docs/assets/social-preview.png` for the repository's social preview (the owner uploads it in Settings, the API cannot set it).
- Released 0.81 from `main` 204b319 via PR #122 (release run 44040632883), merged without waiting for the PR checks at the owner's request (icon and docs only; the release runs its own checks). The Mac still showed the old icon after the update; icon cache suspected.
- Drew six bright icon variants; the owner chose А (yellow, dark bubble with eyes). Replaced the icon in the SVG, the Windows resources (regenerated, pixels compared with the SVG) and the Mac icon script (not run here).

## 2026-11-16 — Claude Code (0.80)

- Released 0.80 from `main` 9c36dd3 via PR #121 (release run 43917733249) with T-189, T-190, T-191. First CI run caught two platform-only test issues in the new T-191 tests (macOS /private/tmp path, Windows absolute path); fixed in the tests. Recorded T-192 and T-193 from the owner's remarks.

## 2026-11-15 — Claude Code (T-181, T-158, T-159)

- T-191 (D-143): Codex usage limits read through `codex app-server` `account/rateLimits/read` every 10 minutes, without a model call; both windows stored, carried in presence (older hosts get the plain limit), coordinator told to spread work by what is left. Unit tests with a fake app-server; no real Codex call made here.

- Read the Mac feedback export of 11-16 (38 remarks, 2 new). T-190 (D-142): no false takeover note after a restart. T-191 recorded (usage percent). T-189 (D-141): export only new remarks, «Очистить журнал» and `clear_feedback`.
- Released 0.79 from `main` e7f22f0 via PR #120 (release run 43756475974); Linux x64 asset checked (checksum, `version`). First Windows test attempt hit an unrelated SQLITE_BUSY flake in `TestTaskOutputIsReadToTheEnd`; the rerun passed.
- T-187 (D-140): update found in the background, downloaded and installed by one button in a dialog. T-188: task list toggle icon. Owner updated the VPS to 0.78 over SSH.
- Released 0.78 from `main` 875b8ce via PR #119 (release run 43747998585); Linux x64 asset downloaded from releases/latest, checksum and `version` checked.
- T-186: shared tasks carry where they run; «Агент на ПК — от ДАЛ» labels; agent removal in a terminal; «Убрать все» for finished tasks. Window check extended (frameless block, clear-done).
- T-185: the computer list no longer shows a disabled agent through its old coordinator chat.
- T-183 (D-139): remote update of the VPS service, `server rename`, 44 px caption row on Windows. Remote update tried end to end in a container against the real signed 0.77.
- Owner installed 0.77's server on a new Debian VPS with one command; all 5 computers joined over the internet.
- Released 0.77 from `main` 6709058 via PR #118 (release run 43724921881).
- T-036 (D-138): `install-server.sh` release asset and `messenger server run/enable/invite/status/disable/revoke`; «сервер» label in the computer list and `server: true` in `list_agents`. Tried in a container (commands, installer with a stand-in systemd); not on a real VPS.
- T-182 (D-137): «Интернет» scope for the hosted broker. Public peers are let in with their own limits (32 slots in all, 8 per source); the owner's external address is the first invitation address; six-digit pairing answers only local sources. Broker tests and the window check; released in 0.76 (PR #117, `main` a10535f, release run 43704189375, 21 assets), not tried between networks.
- Released 0.75 from `main` fd34136 via PR #116 (release run 43694772945, 21 assets). The window check now ignores WebKit's report of a background request cut off by a reload.
- T-158 (D-136): `list_agents` gives `newest_release` with notes from this computer's update channel and `update_available` per computer. T-159 (D-135): `continue_task` for an interrupted task of another computer, closed there only when its worker is certainly gone. Tests in `mcp` and `core`; released in 0.75, not tried between real computers. T-160 confirmed by the owner.
- T-181: the chat footer had its own height cap and scroll, so several update notices scrolled inside the chat and the scrollbars overlapped them. Removed it; at most 3 notices, a new one pushes out the oldest; long text cut to 3 lines. Browser fixture check added to `check-window-controls.cjs`. Released in 0.75.

## 2026-11-14 — Claude Code (merged #108–#113; T-178 Mac connecting screen)

- Released 0.74 from `main` 825fb76 via PR #115 (release run 43648585334): T-179, T-180. Recorded T-181.
- T-179: reviewed another agent's 0.73 work (T-155, T-173/T-174, update ring, MCP-plugin label, grey line). Fixed: mail to an asleep but listed computer was retired after 15 min (a waiting task failed); the update icon now fills a ring from `download.progress` instead of spinning in another colour; refusals give their reason in the journal; the Windows task-list toggle sits beside the window buttons. T-180: the window says project names must match exactly (another network's tasks were refused for a different name). Not released; real downloads not tried.
- Released 0.73 from `main` 8bb64e2 via PR #114 (release run 43641508174, 21 assets). CI on #114 caught a data race in the T-172 test; fixed before merge. Not installed on the owner's computers.

- T-175 (D-134): worker pictures with reports and questions, window thumbnails, coordinator `task_images` (MCP images), sent between computers (large ones shrunk to JPEG ≤ 180 KB). Core, MCP and browser-fixture checks; no real worker yet.
- T-177: `network_lost` / `network_back` coordinator events (once per change, per project, per network). Core test; not tried between real computers.
- T-172: runs record last output, the end of the CLI's turn and, while the process stays, its group's processes by name (Linux /proc, macOS ps, Windows job list). Shown in the task header and `tasks`; journal line once. No closing (Q-030). Verified with a fake worker; real Windows/macOS paths unverified.
- Merged PRs #108–#113 in order, resolving doc conflicts and two code conflicts (update icon uses the ring and T-155's text; the `update_pending` fallback runs before model names are stripped, like T-173).
- T-178: the Mac connecting screen at every start showed «Выбрать каталог данных…» and a retry button. Now a spinner only; reason, retry and note only on a failure; the data-directory choice stays in «Файл». Not compiled here (no Swift on Linux); Mac CI and the owner's Mac verify it. Not released.

## 2026-11-14 — Cursor (T-173, T-174)

- Ноут-Linux on 0.72: the model lists were in its settings and a task with an effort started, but `list_agents` elsewhere showed them empty. The journal also repeated that a mailbox to a computer not in the project was full. Presence no longer drops the model names because another field was refused, and mail to a computer that has left is retired after the reconnect grace. A listed computer's full mailbox still waits. Not checked on the owner's computers.

## 2026-11-14 — Cursor (coordinator journal)

- Read the issue list and the Mac feedback export of 2026-11-14 (35 remarks). Did not copy the journals into the repo. Already shipped and left as they are: T-171, T-152 (export button), T-138, T-150, T-149, T-148, T-161 (D-124), Q-027. Recorded what is still asked: T-172 (Q-030), T-173, T-174, T-175, T-176, T-177. T-157, T-158 and T-159 were already in TASKS. Server failover stays deferred.

## 2026-11-14 — Cursor (closing line of a task)

- «Отчёт отправлен координатору, сессия закрыта» is ordinary grey text, the same size as the message, not the small italic line. Not released. Branch `cursor/report-closed-text-bfd1`.

## 2026-11-14 — Cursor (update icon while downloading)

- The update arrow stays while a release is ready. While this computer downloads or installs, and while another computer's update is under way, the same circle shows a spinning ring. A remote computer does not report progress. Not released. Branch `cursor/update-download-spinner-bfd1`.

## 2026-11-14 — Cursor (project page heading)

- On «Проект», the «Координатор?» mark is a section: «MCP-плагин», with the hint «Подключение к графическому редактору», then Claude Code, Codex and Cursor as before. Not released. Branch `cursor/mcp-plugin-heading-bfd1`.

## 2026-11-14 — Cursor (T-155 update_messenger)

- T-155 (D-133) on `cursor/t155-update-messenger-bfd1`: the coordinator tool `update_messenger` queues a Windows/Linux Messenger update until live work ends; the computer takes no new tasks and shows «ждёт обновления». A Mac refuses with the app-button text. Window remote-update uses the same queue. Result as `messenger_update` and a notice; nothing retried.
- Verified: core, supervisor (queued remote path and local queue), MCP, broker presence fallback, `check.sh`. Not verified: real install between computers, Mac app path, the window on the Mac. Not released.

## 2026-11-14 — Codex (T-168–T-171 release 0.72)

- Released [0.72](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.72), source `f3bd2d45e9f18890419e09996bb7a97bb3b009bd`, [run](https://github.com/kolotiloff/kotel/actions/runs/43600787465). PR #105 and PR #106 checks passed; exact checked #106 head `baf18d23021164c4babc4b96f381c1a15a5f6543`.
- Verified all 21 public assets and five signed manifests/archives, revision, version/build, sizes and checksums. No installation on the owner's computers, real model, installer or account login was run.
- Includes explicit install recovery, Cursor sidebar names, first-login profile validation and current worker model/effort choices. Custom lists and recorded tasks stay unchanged. Windows account acceptance remains with the owner.

## 2026-11-14 — Codex (T-171 model selections, preparing 0.72)

- Researched current official Codex/Claude/Cursor documentation and Cursor's metadata-only model list. Added exact model/effort choices, native argv mapping, task guidance and migration preserving custom settings.
- Owner expanded the ongoing 0.72 release scope. No real model calls. Final full macOS race checks, focused migration/argv/presence tests and Chromium/WebKit passed. PR CI and publication pending.

## 2026-11-14 — Codex (T-170 first login, preparing 0.72)

- Owner requested the new version and clarified the Cursor login issue is on Windows. The remembered message matches the frontend's generic HTTP-400 hint.
- Reproduced a local blocker before terminal launch: discovery passes a default profile path that does not exist until first login, but command construction rejected it. Allow that missing default path, retain strict custom-profile validation, and return specific path errors (D-131). No real account login or model run.
- PR #105 (T-168/T-169) merged after all CI jobs passed. T-170 is on `codex/t170-first-login`; browser checks passed, full checks/PR/release pending. Target combined release 0.72.

## 2026-11-14 — Codex (T-168/T-169 setup recovery and Cursor sidebar)

- Owner reported a closed Codex installation terminal on another Mac leaving 0.71 waiting. Implemented honest unknown status, an explicit Find action and durable recovery after confirmed CLI registration; preserve evidence and prevent late output from registering again. POSIX wrappers record hangup/interruption (D-130).
- Owner also reported a temporary Cursor/VS Code sidebar row. The coordinator name classifier recognized only Claude/Codex; Cursor now merges into the existing Cursor row (D-064). Raw unknown clients have a chat tooltip.
- Work on `codex/t168-setup-recovery`, not released. Full local race checks, final localui tests and Chromium/WebKit fixtures passed. PR CI/publication next; no real installer, model or working chat was run.

## 2026-11-14 — Codex (T-153/T-163–T-167 release 0.71)

- Owner explicitly requested the combined release. Merged [PR #103](https://github.com/kolotiloff/kotel/pull/103), exact checked head `14212a16d4e5a47ccfc7f0680eb6c8aa46f0bf25`, at `daae5642bf80fc6193a05fa143678ecf0bcca1cc` after mandatory checks passed.
- [Release 0.71](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.71) published through [run 43591866974](https://github.com/kolotiloff/kotel/actions/runs/43591866974); all 21 public assets, five signed update feeds/archives and checksums verified. Local full race/cross-build/browser checks and PR CI passed. Real clean-machine installation, login and two-Windows-machine LAN acceptance remain outstanding.
- Inspected the reported Cursor connection read-only: the project's messenger source was Disabled in Cursor, although its configuration and executable existed. Showed the owner the Enable switch; no working-chat test, permission change or real model call. Release record on `codex/t153-t167-release-71`.

## 2026-11-14 — Codex (T-153/T-165/T-166/T-167 combined follow-up)

- Owner added installation/find, CLI folder trust, silent sign-in and failed six-digit pairing between two Windows computers, then explicitly asked to finish and release together with T-163/T-164.
- Implemented terminal installation with durable results and one registration attempt; own-CLI trust confirmation; independent Windows interactive console, Linux login-shell PATH and visible launcher uncertainty; repeated public discovery requests and explicit unavailable-UDP fallback. The frontend was also dropping structured terminal errors; it now displays them with a copyable command. Exact acquaintance-machine failures remain unconfirmed.
- Fake installer, launch/registration, trust and browser interaction checks pass; local full race/cross-build/browser checks pass; PR CI and release pending. See [report](reports/2026-11-14-t153-t165-t167.md).

## 2026-11-14 — Codex (T-163 theme selection, T-164 first-run welcome)

- Reproduced the reported 0.70 settings bug using actual clicks: a popover outside the modal dialog was visible but inert. Theme and language menus now remain inside their owning dialog. The earlier T-154 visual check changed the theme programmatically and did not test option selection.
- Removed the project gate that showed only «Создайте проект» on first launch. The existing welcome page now includes project creation before coordinator setup; the empty task pane is hidden until there is a project (D-126).
- Added repeatable Chromium/WebKit checks and a CI job for real pointer/keyboard selection, system theme, persistence, bridge messages and first-project setup, using only fictional HTTP data. Screenshots at 1100/600 px in both themes checked. Native installed-app acceptance not performed. Local full repository checks passed. Not released.

## 2026-11-14 — Codex (T-154/T-161/T-162 release 0.70)

- Owner explicitly requested publication. Merged PR #101 at `4b7c687eda006e5556536fd18ddbb35d9bcd2670` after required CI checks passed (the informational Windows suite was still running).
- Published [0.70](https://github.com/kolotiloff/kotel/releases/tag/v0.0.0-preview.70) through [release run 43584251128](https://github.com/kolotiloff/kotel/actions/runs/43584251128). All 21 public assets, five signed update feeds/archive signatures, source revision and checksums verified. Full PR CI and another local `scripts/check.sh` passed. No owner installation or real-model acceptance; T-161/T-162 retain those checks. Release record branch: `codex/t154-t161-t162-release-70`.

## 2026-11-14 — Codex (T-154 cards, T-161 waiting, T-162 Cursor coordinator)

- T-154: fixed row/action geometry, retained values during diagnostics, per-provider DOM preservation and discovery/check on return from installation. Browser behavior and layout checked with fictional data in light/dark at 1100/600 px. No models or working Messenger state used.
- T-161/D-124: inspected the owner's reported coordinator chat read-only. Events were delivered, but a finished background shell watch did not resume Codex after its turn ended. Corrected client-specific waiting instructions; active wait for Codex/unknown clients, background task notifications for Claude Code only. No new idle-chat wake mechanism; real Codex acceptance still needed.
- T-162/D-125: added Cursor project connection and window rows, preserving existing config and forwarding the worker guard. Fake protocol client received a question while waiting and a report after its answer; real Cursor acceptance pending.
- Verified: macOS `scripts/check.sh`, all four cross-compilation targets (Windows completed after a dependency download failure), and browser fixture scenarios.
- Owner confirmed 0.69 released. Changes on `codex/t154-stable-agent-cards` await review and a later functional release; [verification report](reports/2026-11-14-t154-t161.md).

## 2026-11-14 — Cursor (T-160 Codex coordinator)

- Codex can be the coordinator (D-123, PR #100, `4c8af3e`). The window writes the messenger table into the project folder's `.codex/config.toml` and leaves every other line, a foreign entry, a turned-off entry and an unreadable file alone. Claude's connection is unchanged. Verified: `scripts/check.sh`. Not verified with a real Codex chat. Not released.

## 2026-11-14 — Claude Code (docs check, T-152 window, 0.68)

- Docs checked against the program (T-151). T-152 reworked with the owner over several rounds: welcome page, the coordinator as one row of «Проект» (this computer only), dialogs close on an outside click, settings and sidebar tidy-ups, feedback export without a jump. T-158 part: `messenger_version` in `list_agents`. Feedback export of 11-14 read; new T-157, T-158, T-159. Owner asked to release before going to sleep.

## 2026-11-13 — Claude Code (0.66, T-148 note texts, feedback review)

- 0.66 released (PR #97): T-139, T-146. GitHub cancelled the publish job once (no Mac runner in 15 min); one re-run published it. All 21 files checked; Linux feed build 66. The CLI watch workflow's first manual run passed.
- T-150 and T-149 (D-122) done on `claude/ui-tweaks` on the owner's word; tests and a window check with fictional data; not released.
- Read the coordinator's feedback export (15 remarks). T-148: note texts say a worker reads a note only when its run ends and that `cancel` stops it now. New tasks T-147 (phone observer, not a priority), T-149, T-150.

## 2026-11-12 — Claude Code (0.65, T-139 CLI watch, T-146 replies kept)

- 0.65 released (PR #96): T-145 (D-120). All 21 release files checked; the Linux feed says build 65.
- T-139: the agent card marks a CLI newer than the checked one «не проверена»; a daily workflow checks the flags and Codex features Messenger passes to the latest CLIs. Checked versions: Claude Code 2.1.322, Codex 0.167.2; Cursor not recorded yet.
- T-146 (D-121): a worker's reply to a computer the server does not know is parked, not deleted, and goes when that computer is back (same or new id).
- Owner: a worker restarting Unity is the project's matter; dropped from the open list.

## 2026-11-12 — Claude Code (0.64, T-145 stuck tasks close where they ran)

- 0.64 merged (PR #95) and released on the owner's word: T-140 to T-144.
- ПК-1 (0.62) refused an update with «идут задачи (3)» after the owner closed those tasks on the Mac: they were interrupted or blocked on ПК-1, which refuses a cancel for them (D-021). T-145 (D-120): an explicit cancel closes such a task where it ran once its worker is certainly gone, or reports `cancel_refused`; the window offers «Закрыть» for this computer's stuck tasks; a refused update names the tasks. ПК-1 must first get this version from its own window.

## 2026-11-12 — Claude Code (T-140 fold arrow)

- 0.63 merged (PR #94) and released on the owner's word; all release files and the five signed update feeds checked in place.
- T-140: the fold arrow of grouped actions moved after the text (variant Б of three shown to the owner). On `claude/ui-tweaks`, waits for the next functional release.
- T-139 (CLI update tracking) recorded as the next task.
- T-141 CLI error output in failures, T-142 run and network journal for `get_log`, T-143 model typo hint.
- T-144: section «Требуют решения» with «Закрыть все» (asks first); choosing a computer opens its newest task. Screenshots with fictional data sent to the owner.
- Coordinator feedback 2026-11-12 (journal of 12 entries): Cursor on ПК-1 failed with no text: its Opus limit was spent until 12/10 and Cursor said so only on its error stream (T-141). Lost report of 11-10 (task-3871…): events from ПК-1 stopped after 16:44:52, the cause is unknown without a journal (T-142). Model-list typo hint (T-143). The rest of the journal was fixed in 0.63 or stays open (server failover). A worker restarting Unity is the project's own matter, not Messenger's (owner, 2026-11-12).

## 2026-11-12 — Claude Code (T-137 lost replies from Ноут-Linux)

- Owner asked to release: 0.63 with T-137 and T-138.
- T-138: a completed run clears a stale «exhausted» limit; `idle_computers` in `list_agents`; the remote update confirmation warns about the server computer.
- The window rebuilt the sidebar every 2 s and the agent cards and task list on every task change, even when nothing on screen changed; that reset hover, tooltips and animations (the owner saw flicker). Unchanged parts now keep their nodes.
- Linux: the menu entry pointed at one version's file of a `messenger install` installation, so after an update from the Mac or by hand the menu still started the old version. It now starts the installation's `bin/messenger` link; the new client fixes an existing entry when it starts.
- Linux: a downloaded newer program updates the installation and opens from it, while the client runs; `install` still needs a stopped client and now says so in plain words instead of «client is already running». A remote task that never accepted, or never answered a cancel, closes at once; the window offers «Закрыть» for it.

- Read the coordinator's feedback journal from the Mac (11 remarks) and its issue list (row 34). Found why Ноут-Linux's replies never reached the Mac: its outbox was stuck behind 50+ messages for a full mailbox (D-119). Fixed, with a supervisor test that fails on the old code.
- The window says «Нет ответа от «X»» for an unaccepted task; `not_accepted` says when the task may be running there.
- Other remarks of the journal not handled yet: lost report from ПК-1 (11-10 18:51, may be the same cause), server failover and a coordinator event when every computer is lost, workers restarting GUI apps.

## 2026-11-10 — Claude Code (T-136 firewall after updates; 0.62)

- README rewritten for 0.61 with window screenshots (PR #93).
- The owner's remote update of ПК-2 (the server, Windows) cut the network: the firewall asked again for the new version's folder. T-136 (D-118): the Windows client now runs from one path for every version. ПК-2 itself still needs someone to press «Разрешить доступ» there.
- PR #93 merged and released as 0.62 (`v0.0.0-preview.62`); every download and signed update file is in place.

## 2026-11-10 — Claude Code (0.61 released)

- PR #92 merged and 0.61 released (`v0.0.0-preview.61`); every download and signed update file is in place. The first Windows CI run failed in the feedback export test (home folder comes from USERPROFILE there); fixed in the test.

## 2026-11-10 — Claude Code (T-133 scroll, T-135 feedback; 0.61 ready)

- T-133: the task chat keeps its place while the owner reads; down arrow, «Новые сообщения».
- T-135 (D-117): feedback journal: bug icon in the window, `report_feedback` / `export_feedback` for the coordinator, zip export.
- Coordinator list file updated with versions and given to the owner. Owner asked to release 0.61.
- Owner's UI tweaks: sidebar agents without circles, a busy agent reads «Claude работает» / «Codex ждёт ответа»; the feedback icon sits next to the version at the bottom of the sidebar; the feedback dialog keeps one height for the picture row and shows the export as folder + file name with a copy icon. Language and theme moved from the sidebar into «Настройки программы» (gear next to the feedback icon); later app settings go there too.

## 2026-11-10 — Claude Code (coordinator list rows 24, 26, 30, 31, WIP)

- T-134 (D-116): a refused answer opens the question again; `not_accepted` after 5 minutes; `network_note` when the server has not been heard from; `idle_computers` in `wait`; watch command in `--help`.
- Owner looked at moving «Отключить» next to «Подключено» and chose to keep it where it is.
- Next: T-133 scroll arrow (screenshots first), then 0.61 when the owner says so.

## 2026-11-10 — Claude Code (T-132, coordinator list rows 28 and 32, WIP)

- T-132 (D-115): tasks follow a computer into a new network by a lasting computer id; starts are never re-sent.
- T-134: watch command first in the coordinator instructions and in every `wait`/`tasks` result; `get_log` gives a reason for an empty log; Codex and Cursor failures carry the CLI's error text.
- A flaky supervisor test fixed: the background coordinator repair finishes before the store closes.
- Still to do for 0.61: rows 24, 26, 30, 31 of the coordinator list, T-133 (scroll arrow, screenshots first).

## 2026-11-10 — Claude Code (T-131 stuck tasks, WIP)

- T-131 (D-114): lost-contact status for other computers' tasks; own task out of reach shows «Закрыть» instead of input and stop; right-click «Удалить из списка». Dialogs close with a cross. Screenshots shown to the owner.
- The owner's Mac/ПК-2 mismatch comes from moving the server (new network, new ids): recorded as T-132.
- The coordinator's list (rows 24–31) still needs to be gone through.

## 2026-11-10 — Claude Code (0.60 released, busy update icon)

- 0.60 released from PR #91.
- T-128 (owner): the yellow «Обновление запрошено…» line is replaced by the update icon, dimmed and pulsing, with the state on hover. On `claude/ui-tweaks`, not released.

## 2026-11-10 — Claude Code (night: 0.60 changes T-128, T-126, T-115, T-129, T-114, T-113)

- T-128: notices above the reply box; update icon with a confirm on older computers' cards. Restart icon and «update after the tasks» deferred.
- T-126: a task on a computer out of reach says «Связь потеряна, исход неизвестен»; the coordinator sees `contact_lost`.
- T-115, T-129: the task header and `tasks` say whether the worker had «Любые команды»; a client started inside an agent sandbox is reported in the window.
- T-114: coordinator tool `note_task`. T-113 (D-113): `continue_task` for another computer's finished task.
- All on `claude/ui-tweaks`, checked with `scripts/check.sh` and fake stores only; not released (the owner releases 0.60).

## 2026-11-10 — Claude Code (release 0.59, T-130)

- 0.59 released from PR #90 (T-111, T-112, T-117–T-125, T-127).
- T-130 (D-112): the coordinator may answer a question to the owner; the window shows it as the coordinator's answer. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-121 task time label, T-122 one place for «Любые команды», T-123 restart waits for tasks)

- The update button at the bottom left shows a down arrow with a bar (owner); the page menu with «Перезагрузить» (it only reloads the page) is gone outside text. T-126, T-128, T-129 recorded for 0.60.
- T-127 (D-111): own server or joining another one, not both; «Отключить» leaves the server; a computer that joined again is listed once; the network error clears on a change.
- T-124: stop and send in the reply box are drawn icons on one grid, level and alike, with the same hover.
- T-125 (D-110): the owner's message to a worker waiting for the coordinator answers its question at once.
- T-123: the restart warning lists the running tasks and by default waits for them, then restarts by itself (owner's variant 1).
- T-122 (D-109): the switch for other computers' tasks is on «Агенты» under «Любые команды» and on by default (owner's decision).
- The owner chose variant 2 of three mockups: the task row shows «сегодня 21:49», «вчера 18:05» or the date; full times are in the tooltip. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-117, T-119, T-120, T-112, T-118)

- Coordinator's chat had six tools: its entry in Claude started the client's copy of an old version. T-117: the entry starts the installed program, our stale entry is replaced by itself, and `messenger coordinator` relays to the updated program (D-107). A chat open before this version needs one reconnect or a new chat.
- T-120: the coordinator watches in the background (`coordinator-watch`) and ends its turn, so the owner's messages reach it; wait waits at most 120 s.
- T-112: `task_messages` reads the last messages of any task. T-119: own tasks name this computer. T-118 is blocked by Q-029 (continuing an interrupted run would relax D-021).
- All on `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-111 open other computers' tasks)

- Owner on 0.58: some tasks in the list would not open. They were other computers' tasks, now mixed with own ones (T-110) but still not clickable. They open as a read-only card now. On `claude/ui-tweaks`, not released.
- The same owner restarted ПК-1's client during tasks after an update; the window asks first («Перезапустить всё равно») and the interrupted runs wait for the owner with an unknown result, as designed (no automatic retry).

## 2026-11-09 — Claude Code (release 0.58)

- PR #89 merged and released as 0.58 (`0.0.0-preview.58`): T-097 to T-110 and a ten-minute test budget per package in `scripts/check.sh` (the supervisor package timed out on CI at five).
- Linux computers installed with `install` cannot update themselves from 0.57 (T-107): install 0.58 there by hand once. Other computers' tasks from coordinators on 0.57 show which computer gave them, not where they run (T-110).
- Tasks from other computers run with permission checks unless «Любые команды для задач других компьютеров» is on, on the computer that runs them (D-097); the owner hit this on ПК-1 and Linux.

## 2026-11-09 — Claude Code (T-097 hints in the chat)

- The answer hint moved from under the reply box into the chat, in italics under the owner's answer (owner's choice). On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (release preview.57)

- Merged #88 (T-096 agent filter, T-078 remote update, reply box without a needless scrollbar) and released preview.57; all files checked (Mac, Windows x64/ARM64, Linux x64/ARM64, checksums, 5 signed update feeds and archives).
- Remote update works only between computers on preview.57 or newer: the first install of preview.57 on each computer is by hand.

## 2026-11-09 — Claude Code (T-078 remote update)

- T-078 (D-100, Q-025 a): «Обновить программу» in another computer's menu; that computer installs its newest signed update and restarts its client only when no task runs; a Mac refuses. Computers report their version, shown on the cards. On `claude/ui-tweaks`, not released. Real Windows/Linux installs between computers are left to CI and the owner.

## 2026-11-09 — Claude Code (T-096 agent filter)

- The owner did not see a running task of ПК-1: the agent filter was «Cursor». T-096: choosing a computer resets the filter; a hidden active task is announced with «Показать всех агентов». On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (release preview.56)

- Merged #87 (T-083 to T-095) and released preview.56; all files checked (Mac, Windows x64/ARM64, Linux x64/ARM64, checksums, 5 signed update feeds and archives).
- The owner works from another flat with all four computers through his own VPN; it works because the VPN gives private addresses. BROKER.md now says how a VPN works with "local network" and that 100.64.0.0/10 is refused.

## 2026-11-09 — Claude Code (coordinator's list done, security fixes)

- T-087 full last worker message kept and read with `task_output` (D-098); T-088 tokens in every report; T-090 the newest coordinator chat takes over (D-099); T-092 computers stay listed while reconnecting; T-093 `list_agents` explains empty models, limits and folders. T-089 waits for Q-027.
- T-094 security fixes (D-097, Q-028): network tasks without full access by default, outbox can no longer be stopped, broker hardening, log redaction, CI permissions and smaller items. Two helper agents did the broker and small fixes in separate worktrees; merged by cherry-pick.
- All on `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (coordinator's list, T-091)

- The coordinator's list of Messenger issues became T-087..T-093 and Q-027 (a worker that cannot commit next to another session). T-091: a failed run says why in plain words (not signed in, error exit, crashed, ended without a report) before the raw evidence; the window shows it in Russian. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-086 fresh coordinator chat)

- The owner moves all work to Messenger and wants a fresh coordinator chat each day and night. T-086: the coordinator's instructions tell a new chat to start from `tasks` and its cursor; `wait` from 0 would replay the whole history. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-085 write to a working worker)

- T-085 (D-096, Q-026 a): the owner writes to a working worker; the note waits and the same conversation continues with it when the current run ends; a report written meanwhile is held. On `claude/ui-tweaks`, not released. Security review: all four reports are in; fixes follow.

## 2026-11-09 — Claude Code (T-084, security review started)

- T-084: the reply box is one line, grows with its text and shrinks after sending; buttons at its bottom. T-085 (write to a working worker) waits for Q-026. A full security review was started at the owner's request.

## 2026-11-09 — Claude Code (T-083)

- T-083: another computer's agent card shows «Задачи: N идёт, N ждёт ответа» instead of «Задачи на этом компьютере». On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (release preview.55)

- Merged #86 (T-079 to T-082) and released preview.55; all files checked (Mac, Windows x64/ARM64, Linux x64/ARM64, checksums, 5 signed update feeds and archives).

## 2026-11-09 — Claude Code (T-082 no title bar on Mac and Linux)

- T-082 (D-095): the page runs to the top edge on Mac (transparent title bar, system buttons at the top left) and Linux (empty GTK title bar, page buttons). Verified: Linux window under Xvfb, page in Chromium with a stubbed Mac bridge. The Swift app is checked by CI and the owner. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-081 limit advice)

- T-081 (D-094): `start_task` warns the coordinator (`limit_note`) when the chosen agent was last close to or at its limit; `list_agents` marks a passed reset. Advice only. On `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-080 limits)

- The owner sees no limits on the Mac and no percent elsewhere. Causes: limits come only from worker tasks on that computer; Claude sends a state, not a share we can read; Codex prints none in `exec` mode. T-080 (D-093): cards name the window and reset, clearer empty text, and the agent's own limit fields are kept for the coordinator (`limit.reported`). On `claude/ui-tweaks`, not released; not verified with real agents.

## 2026-11-09 — Claude Code (T-077, release)

- T-077 (D-091): the window restarts the old background client by itself after an update when no task runs; asks only otherwise. The owner's wish to update another computer remotely is T-078, Q-025.
- Released preview.54 (PR #85) and checked its files. T-079 (D-092): a start screen instead of the restart popup, chosen by the owner from mockups; on `claude/ui-tweaks`, not released.

## 2026-11-09 — Claude Code (T-076, UI tweak)

- T-076 (D-090): statistics of the whole network and filtered by the computer chosen in the sidebar; another computer's agents with their limits, view only. Usage travels with presence only when it changes. The owner approved the look from screenshots with test data. Collected on `claude/ui-tweaks`, not released.
- Language and theme lists have the same width in both languages.

## 2026-11-09 — Claude Code (T-074, T-075, UI tweak)

- Owner's first working days with the program: the coordinator stops reading the owner while it waits and forgets workers' events after an interruption (T-074, D-088); workers that could not commit finished with a cut report (T-075, D-089). Both changed on `claude/ui-tweaks` with tests; not released, the owner asked to collect changes first.
- The empty «Самые затратные задачи» card: «Пока пусто» aligned with the rows.

## 2026-11-09 — Claude Code (releases 50–53, backlog tidy)

- Merged #81 (T-071), #82 (T-070), #83 (T-072 + T-073 decision); released preview.51, .52, .53 and checked every release has all its files. preview.50 (T-057) checked too.
- T-030 and T-019 moved to Done: both were already done (T-029, T-059); Q-001 marked answered.

## 2026-11-08 — Claude Code (T-072 resource locks)

- `start_task` takes an optional `lock`; a later unfinished task with the same lock on the same computer waits to start (D-086). The window says «Ждёт ресурс «…»», the coordinator sees `waiting_for_lock`.
- Verified: core and MCP tests, `check.sh`. Not verified with real workers.

## 2026-11-08 — Claude Code (T-070 readiness)

- Each computer's presence report says whether it takes other computers' tasks and which projects have a folder; `list_agents` shows `accepts_tasks` and `has_project` (D-085). An older host refuses the field; the report then goes without it for 10 minutes.
- Verified: broker, core, supervisor tests, `check.sh`. Not verified between real computers.

## 2026-11-08 — Claude Code (T-071 task activity, T-049 split)

- T-049 split into T-070…T-073 and Q-024. T-071: the coordinator's `tasks` shows an open task's last worker action with its time and every task's tokens (D-084).
- Verified: core and MCP tests, `check.sh`. Not verified with a real coordinator.

## 2026-11-08 — Claude Code (T-057 remote log)

- Coordinator tool `get_log(computer, lines)`: request and reply go through the mailbox; the other computer answers only with «Отдавать журнал по сети» on (off by default) and removes ids, codes and keys (D-083). Screenshot: docs/mockups/log-share-built.png (stubbed).
- Verified: core, supervisor (two computers, real broker), MCP tests, `check.sh`. Not verified between real computers.

## 2026-11-08 — Claude Code (T-053 Windows installation)

- A double click installs the program for the user (D-082): programs folder, Start menu, «Приложения» with «Удалить»; data always kept (Q-023). `install` and `uninstall` commands on Windows.
- Verified: plan tests, `check.sh`, `check-builds.sh`, a new CI step that installs and removes on the Windows runner. Not verified by hand on Windows.

## 2026-11-08 — Claude Code (T-052 short invitation)

- 6-digit code next to the long one (D-081): found on the local network over UDP 47100, proved with SPAKE2, 3 tries, 10 minutes. New dependency `filippo.io/edwards25519` v1.1.0. Screenshot: docs/mockups/short-invite-built.png (stubbed).
- Verified: pairing tests on this computer (loopback), `check.sh`. Not verified: two real computers, firewalls, broadcast on Wi-Fi.

## 2026-11-08 — Claude Code (T-047 shared task list)

- Each computer shares the tasks it started (7 days, up to 50, start of the report) through the broker's `POST /v1/tasks`; the task list shows the other computers' tasks of the project read-only (D-080). Screenshot: docs/mockups/shared-tasks-built.png (stubbed data).
- Verified: broker test (limits, revoked, replacement), store test (what is shared, duplicates hidden, dropped on leaving), two-computer supervisor test, `check.sh`, headless Chromium. Not verified between real computers.

## 2026-11-08 — Claude Code (T-059 window language)

- «Язык» in the sidebar: Russian (default) or English (D-079), on top of T-069. Client messages, CLI and Mac menus stay Russian.
- Verified: translation coverage test, `check.sh`, headless Chromium in English and Russian. Not verified: native windows.

## 2026-11-08 — Claude Code (T-069 Linux window)

- Linux window with the system's WebKitGTK through `purego` (D-078), on top of T-068. Browser path kept as fallback.
- Verified in this container under Xvfb: page shown, Ctrl+C closes, no display falls back. Not verified on a real Linux desktop.

## 2026-11-08 — Claude Code (T-068 token statistics)

- «Статистика» tab (D-077): today / 7 days / 30 days, total, bar per day with a tooltip, by agent, by computer, ten most expensive tasks (click opens the task). Backend: `Store.UsageStats`, control `usage-stats`, `GET /api/usage-stats?period=`.
- Verified: core and route tests, `check.sh`, headless Chromium with stubs in both themes. Not verified: native windows, real usage.

## 2026-11-08 — Claude Code (T-062 Windows window without title bar)

- Windows window without the system title bar (D-076): own minimise, maximise, close; drag by the tab row and the sidebar top; double click maximises. Built on `claude/t061-agent-cards`, released together with T-061.
- Verified: Windows cross-build with vet (x64, ARM64), page controls in headless Chromium with a stubbed bridge. Not verified on a real Windows computer.

## 2026-11-08 — Claude Code (T-061 agent cards)

- Agent cards and the settings dialog built as approved (D-070, D-075): check, gear and on/off switch per card; four steps; one «Задачи» button. The switch keeps the agent's settings and hides it from the coordinator and other computers. Claude lists `haiku, sonnet, opus` from the start; models are one comma-separated field. Screenshot: docs/mockups/agent-cards-built.png (stubbed data).
- Cautious choices (Q-022): «Удалить» opens the official page; «CLI неисправен» not shown yet.
- Verified: core, window route, protocol and diagnostics tests, `check.sh`, headless Chromium with stubs in both themes. Not verified: native windows, real agents.

## 2026-11-08 — Claude Code (before preview.42: owner's answers)

- Owner's answers: no dollars, tokens only (D-074); server status «Подключено / Нет связи / Не подключено» (Q-021); project rename stays local (Q-019); «v0.42» display with unchanged tags (Q-020).
- Owner's order of work recorded in TASKS: design (T-061, T-062), then statistics (T-068), Linux window (T-069), language, shared list, short invitation, Windows installation, remote log, coordinator wishlist. Owner: release an update after each step.
- Verified: `check.sh`; task rows in headless Chromium with stubs show tokens only.

## 2026-11-08 — Claude Code (T-058 what a task spent)

- The task list shows each task's cost (Claude's own estimate) or tokens (Codex, Cursor); the task header shows input, cached and output tokens (D-068). Remote tasks report their total back.
- Verified: adapter and core tests, `check.sh`, mocked screenshot. Not verified: real CLI output (no real models), Cursor's usage format, anything on the owner's computers.
- Statuses shortened, with commas («Готово за 3 мин, $0.42»; the owner does not want dots between words). T-060: Claude on Ноут-Linux was blue because a chat had once used Messenger's tools there and that connection never expires; blue now means a running task only (D-069). T-059 (Russian/English window) recorded.

## 2026-11-08 — Claude Code (T-056 one switch for commands, login and logout on cards)

- The owner turned «Любые команды» on everywhere but it did not help. Cause found in code: an answer or a follow-up ran with the setting its task started with. Now such runs take the agent's current setting. Logs on the owner's computers were not read: they are not reachable from this session.
- One «Любые команды» switch for every agent of the computer on the Agents tab (D-067); the per-agent switch is gone from the dialog.
- Cards: «Войти» when no login is confirmed, «Выйти» (asks first) after a confirmed login; an agent with the standard profile is checked too, which used to leave «Не проверен» without a button. «Проверить» moved out of the card: the window checks on open and when the owner returns after signing in or out. Card actions are one row: «Задачи», «Настроить».
- preview.40 was released earlier today (T-055).
- Later the same day: «Настройки» on cards; dialog statuses stay on their button's line; click a computer in the sidebar to filter tasks; agent icon in the name line so chat text starts at the edge; a run without a report keeps the worker's last message.
- Ноут-Linux Codex: the owner's screenshot shows the cause, `~/.local/bin/codex-code-mode-host` is missing (Codex installed incompletely), so the Messenger tools can not run. Not a Messenger fault. Advised to reinstall Codex.
- Owner's idea of fetching logs from any computer recorded as T-057 / Q-018.
- Then: a slider for «Любые команды», new worker agents start with it on, the agent dialog saves by itself, the update is one «Обновить» button. Not done yet: the Server tab's on/off buttons are not sliders yet.
- Verified: tests, `check.sh`, mocked screenshots. Not verified: `claude auth logout` and the other sign-out commands on real CLIs, anything on the owner's computers.

## 2026-11-08 — Claude Code (T-055 confirm popup; project settings in the selector)

- Removing a project now asks in a popup «Удалить проект «X»?» with «Отмена» and «Удалить» instead of a second click on the same button (owner).
- The project selector has «Настроить проект…»: it opens the project dialog with the folder and rules. The folder bar on the Agents tab is gone; the current folder is shown in that dialog.
- «Любые команды» is a two-button switch «Не разрешены / Разрешены» instead of a checkbox.
- Verified: `node --check`, `check.sh`, a static screenshot of both dialogs in headless Chromium (no running client). Not verified: the flow against a live client, on Mac, Windows or Linux.

## 2026-11-08 — Claude Code (T-054 full access for workers, T-055 remove a project)

- preview.38 released from PR #68. The owner's coordinator found that only Cursor on PC-1 could commit: Claude workers wait for command approval, Codex's sandbox has no network. «Разрешить любые команды» per agent (D-065). The owner's missing task on the Mac was another project selected in the window, not a bug.
- «Удалить проект» in the project dialog (D-066): refused while a task of the project is unfinished; history kept.
- Verified here: adapter, core and window route tests, `check.sh`. Not verified: real CLIs with the switch; the dialogs in a browser.

## 2026-11-08 — Claude Code (sidebar without «координатор»; T-052, T-053 planned)

- PRs #66 and #67 merged. The sidebar no longer marks agents as «координатор» (D-064). The owner asked for a 6-digit invitation (T-052, Q-017) and a normal Windows installation with removal from Settings (T-053); both planned on `claude/t052-t053-plan`.
- Verified here: JS syntax, `check.sh`. Not verified: the sidebar on Mac and Windows.

## 2026-11-08 — Claude Code (T-051 continue a task; agent card lines)

- `continue_task` resumes a finished task's conversation with a follow-up (D-063), kept simple: no recovery after a restart; unclear or remote tasks refused. Agent cards: «Выполняет задачи» removed, each state is one short line in one font (owner's feedback on preview.37).
- Verified here: core and coordinator tests, `check.sh`, a headless Chromium screenshot of the cards. Not verified: real CLIs resuming a finished conversation.

## 2026-11-08 — Claude Code (T-050 worker rules, short reports)

- preview.37 release started from `main` da18160 (PR #65). The owner's coordinator proposed ways to save tokens; points 1 and 2 are done (D-062): per-project worker rules copied into each task (also remote), a built-in short-report rule, and `report` fields `changes` / `tests` / `files` stored as labelled lines. Continuing a finished task is T-051, kept simple at the owner's request.
- Verified here: core tests (rules stored, copied, kept, sent to the other computer, its own rules not used), report composition, MCP argument test, window route test, `check.sh`. Not verified: real CLIs filling the new fields; the dialog in a browser.

## 2026-11-08 — Claude Code (T-048 computer names)

- The owner's Linux laptop joined as «Ноут-Linux», but its own window showed the system name, and a rename in «Имя в сети» never reached the others (D-039 kept the joining name). Now each report carries the window's name and the broker renames the device (D-061); a computer that joined earlier takes its joining name. The coordinator's wishlist from the owner's project is recorded as T-049; the shared task list is T-047.
- Verified here: broker test (rename reaches the host's roster and device list, the connection file keeps it), core test of taking the joining name, `check.sh`. Not verified on the owner's computers.

## 2026-11-08 — Claude Code (T-046 owner's UI feedback)

- After updating to preview.36 the owner found: the restart button on the left and «Перезапускаем…» written in it; agent statuses empty until the setup dialog's check; stretched dialog buttons; «Подключить исполнителем» unclear; on Linux the page opened in the browser (no Chromium-based browser installed, Q-016). Changed as in D-060.
- Verified here: core test of disconnecting, window route test, `check.sh`, headless Chromium screenshots of the restart dialog, the cards (three automatic checks) and the setup dialog. Not verified: a real Windows, Mac or Linux window.

## 2026-11-08 — Claude Code (T-045 icons, Windows update restart)

- The owner's Linux agent said there is no menu entry: our doc was stale (the first `messenger open` adds one since preview.35), but the entry had no icon. Now Linux gets the icon (SVG in the user's icon folder) and the page has a favicon. Windows had no icon at all: `scripts/gen-icon` draws the Mac icon with the standard library and writes `cmd/messenger/rsrc_windows_{amd64,arm64}.syso` (a hand-written COFF resource; an external resource tool was not allowed to run here); the window loads it.
- The owner pressed «Обновиться» on Windows: «Обновлено. Окно откроется заново.», then nothing. The window was closed by `Terminate` from another goroutine; it posts WM_QUIT to the calling thread, so it was lost. Now it runs on the window's thread.
- Verified here: the PE files built for amd64 and arm64 contain the icon resources at relocated addresses (read back with `debug/pe`); tests of the generator and the Linux entry; `check.sh`. Not verified: the icon and the restart on a real Windows; the icon in a Linux desktop.

## 2026-11-08 — Claude Code (T-044 limits per agent)

- Each agent's last reported usage limit is kept and given to the coordinator as a `limit` field of `list_agents`, shown on the agent card («Лимит») and sent to the other computers (D-059). The coordinator asked for a field, not text in the report.
- Verified here: `check.sh`, Windows vet, parser tests (Claude and Codex shapes), core and a full supervisor run with a fake CLI that hits its limit. Not verified: what the real CLIs print (Q-015); a real network.

## 2026-11-08 — Claude Code (T-043 models per agent)

- PR #63 merged (722c51f); preview.36 release started. The owner's coordinator asked for exact model names for Codex and Cursor: it may not guess them. Now the owner lists them on the agent card, `list_agents` returns them, and Codex and Cursor refuse an unlisted name (D-058). `list_agents` also uses the computer's own name now.
- The owner also wants each agent's remaining limit known to the coordinator, as a separate field (T-044, not started).
- Verified here: `check.sh`, Windows vet, new core, broker, window-route tests. Not verified: real CLIs with listed names; a mixed network of preview.36 and newer computers.

## 2026-11-08 — Claude Code (T-042 owner's two-computer test, follow-ups)

- The owner's test passed: the Claude coordinator on the Mac gave Codex on Windows an audit and got the report. Follow-ups done: tool actions in the feed are grouped into one collapsible line; the computer has its own name on the «Сервер» tab, the host included; tasks of other computers are accepted by default (D-056); Codex trust is read from all `config.toml` forms; «Войти в аккаунт» and «Установить …» buttons (D-057); on Windows no inner frame and a title bar in the theme's colour.
- Verified here: `check.sh`, `GOOS=windows go vet`, new tests (trust forms, names, login commands per OS, routes), headless Chromium screenshots of the grouping and of the Windows layout. Not verified: real Windows (title bar, terminal login, install page), the real Codex config, the Codex and Cursor install page addresses (not reachable from here).

## 2026-11-08 — Claude Code (T-042 progress between computers)

- The owner ran preview.35 on a Mac and a Windows computer: Windows hosted the server, the Mac joined and gave Codex on Windows a task. It was first refused because «Задачи других компьютеров» was off (Q-014, by design); the refusal showed as an English note in the middle of the feed. After turning it on, Codex worked on Windows, but the Mac showed nothing until the end.
- Now the Mac shows «Принято на компьютере …» and the worker's progress lines (D-055), and known refusals are explained in Russian. Tested with core tests (two stores, messages carried by hand); the window change is checked for syntax only. Not tested on two real computers.

## 2026-11-08 — Claude Code (T-041 agents on Windows)

- The owner ran preview.34 on Windows: the window opened in the browser (as designed, D-045). Claude Code was found but «Проверить версию и вход» showed nothing: the check ran only on macOS and asked for login only for one exact version. Fixed (D-051). Codex was not found: newer npm packages keep `codex.exe` in `vendor/<target>/bin`, not `vendor/<target>/codex`; both are searched now. Cursor is `%LOCALAPPDATA%\cursor-agent\agent.cmd`, a script that runs `versions\<newest>\node.exe index.js` through PowerShell; Messenger now starts that pair directly (D-052). Verified with tests on Linux; not on a real Windows computer.
- The owner did not want the browser tab and console on Windows: the window is now the program's own (WebView2) on Windows and an app-mode window on Linux (D-054). Linux was run here with a fake browser (window file, page answered, cleanup on close); WebView2 is compiled only, not run.
- The owner asked for a button to choose paths instead of typing them: «Выбрать…» opens the system's dialog (D-053). Tested with a fake dialog; the real dialogs (Windows, macOS, Linux) are not checked here.
- PR #62 merged and preview.35 released (48b883e). CI found two problems on the way: GitHub's download server returned 504 for Sparkle (the download now retries, up to 15 min on `claude/t041-sparkle-retry`), and a supervisor test caught a race: `Wait` closed `StdoutPipe` before the last lines were read, so a finished task could be marked unverified. Now a plain pipe is read to the end, and output still open 5 s after the exit is not trusted.

## 2026-11-07 — Claude Code (owner's Mac results)

- The owner's Mac: the Claude coordinator, connected by the window itself in preview.34 (T-039, no Terminal), gave «Посчитать 5 + 5» to the real Cursor CLI; Cursor read the task, reported «5 + 5 = 10» and its model, and the session closed. Earlier Codex and Claude Code tasks in the same project also finished. This is the first check of T-039 with the real Claude Code.
- Noticed: Cursor's progress lines in English («I'll start by reading…») are shown in the report. Possible follow-up: show only the final report.

## 2026-11-07 — Claude Code (T-040 faster release)

- The owner found a release too slow (about 15 minutes). The Mac checks ran only after the Windows and Linux job. Branch `claude/t040-faster-release`: a separate «Mac checks» job runs next to it, and «Build, sign and publish» waits for both. The checks themselves are kept. Expected: about 10 minutes. Not verified until the next release run.
- PR #59 (T-039) merged; preview.34 released (run 42396560953, 21 assets). Checked here: the Linux x64 download, its SHA-256 and `version`.

## 2026-11-07 — Claude Code (T-039 coordinator without Terminal)

- The owner asked not to type the `claude mcp add` command. Branch `claude/t039-connect-coordinator`: the window connects the coordinator by itself after a project is created and on «Подключить к Claude» (D-050). Every worker run is marked so the coordinator server gives it no tools.
- Verified on Linux with a fake Claude CLI: unit tests (connect, already connected, another entry kept, failure shown once and not retried, no Claude agent), and an end-to-end run of the built program in a browser: a new project was connected, the entry in `~/.claude.json` started the coordinator, which answered `list_agents`; an error from Claude was shown with its message. Not verified: the real Claude Code, Windows, Mac.

## 2026-11-07 — Claude Code (T-012 Cursor names)

- The owner saw «cursor» in lower case under a computer in the sidebar. Fixed: the sidebar's short names, the task list's agent filter (it had no Cursor, so the Cursor card's «Задачи» link selected nothing), the `agent-set` help, and the `check-cli` line, which now prints «Claude Code», «Codex», «Cursor». A new test requires a proper name for every task agent in each of the window's name lists and in the filter.

## 2026-11-07 — Claude Code (release preview.33, window grant fix)

- PR #55 (Cursor) merged into PR #54; PR #54 squash-merged to `main` (56ee506); PR #53 closed (its commit was already in #54).
- The first preview.33 release run (42386214790) stopped in `check.sh`: `TestWindowAuthorizationIsScopedIdempotentAndNotRestored` saw a model start for a refused session. Cause: the window's grant (Claude test session and Codex setup) opened model calls before the store refused the alias, and withdrew them after; the 30 ms loop could claim the refused session's queued message in between. Now the store is checked first (`CheckAuthorizeSetup`, `AliasInUse`) and only then the grant is made. A new test repeats refused grants with the loop running and failed every time before the fix.
- PR #56 merged (3ae2058); preview.33 released (run 42388079985, 21 assets). Checked here: downloads via the README links, SHA-256, `version`, and the Linux amd64 update signatures against the app's key.

## 2026-11-07 — Claude Code (T-012 Cursor tasks)

- The owner said there is no rule against Cursor. Branch `claude/t012-cursor-tasks`: Cursor as a task worker (D-049), tested with a fake Cursor CLI only; no real Cursor or model calls.

## 2026-11-07 — Claude Code (D-047 downloads, T-038 updates on Windows and Linux)

- Branch `claude/t016-download-buttons`: plain downloads behind README buttons (D-047), and signed in-window updates on Windows and Linux (D-048): `internal/selfupdate`, `/api/self-update`, the window's button, relaunch, signing in the release (`scripts/sign-other-updates.py`).
- Verified on Linux here with a test key (preview.900 → preview.901 through the window); Windows-only replace tests run on the Windows CI runner. No real model calls; Cursor not run.

## 2026-11-07 — Claude Code (T-016 Windows and Linux)

- Branch `claude/t016-windows-linux`, PR #52: Windows platform layer (job objects, LockFileEx, process snapshot, boot identity, background start), `.exe`-only agents, `messenger open` for a browser window, archives for Windows and Linux in CI and in the release. D-043 to D-046; Q-014 settled (off by default).
- Windows CI found that a job's name disappears when its last handle closes; the client now keeps the handle for the run and treats an unreachable job as not proven. SQLite path on Windows fixed (drive letter).
- Windows CI also found that a rename over `active-runs.json` fails while a reader has it open; the replace and the read now retry for up to 2 s (a refused rename changes nothing).
- PR #52 merged (squash, 11d938c) after two green CI runs on 1ce5622; preview.32 released (run 42380342750).
- No real model calls; Cursor not run; no real Windows desktop used.

## 2026-11-07 — Claude Code (T-037 tasks between computers)

- PR #49 merged, preview.30 released (run 42370126728). PR #50 merged after green CI on Linux and macOS, preview.31 released from 019f30a (run 42371886488).
- Branch `claude/t037-network-tasks`: broker mailbox, remote and mirror tasks in the store (schema 3), the client's 3-second exchange, `list_agents`/`start_task` across computers, the accept switch on «Сервер» (off by default, Q-014). D-041, D-042.
- No real model calls; Cursor not run; Mac app not run. Two clients on one Linux machine exchanged a task through the window API and the coordinator.

## 2026-11-07 — Claude Code (T-015 «Сервер» tab polish)

- Branch `claude/t015-status-style`: one status style, one-row server controls with locked fields, tooltips instead of hint lines, joined devices in the sidebar with a right-click «Отозвать», icon copy in the invitation, quiet update block, font-measured text centring. The owner approved it on a live preview; released as preview.29.
- No real model calls; Mac app not run.

## 2026-11-07 — Claude Code (T-035 computers and agents in the sidebar)

- preview.29 released from df7ade8 (PR #48). Owner asked to continue without them.
- T-035: presence reports (`POST /v1/presence`), the roster in the server status, sidebar cards for other computers. VPS optional (D-040). No real model calls; a helper program played the second computer.

## 2026-11-07 — Claude Code (preview.28 released)

- PR #46 (T-033) merged after green CI on Linux and macOS; released as preview.28 from 98d346e (run 42360015163). Assets: the app zip, `update-darwin-arm64.json` and its `.sig`. Not yet checked on the Mac.

## 2026-11-07 — Claude Code (T-031–T-034)

- PR #45 merged: T-034 failure reasons and reset time, T-031 bounded `wait`, T-032 lean `tasks` (`if_version` instead of `if_cursor`, because starting or cancelling a task changes the list without an event), window tweaks.
- T-033 on `claude/t033-resume-brief`: resumed `read_task` without the task text. Fake-CLI resume test checks both the short and the `include_task` answer.
- No real model calls; Mac app not run.

## 2026-11-07 — Claude Code (no references to other products)

- At the owner's request the docs no longer name or link other products: the earlier comparison document was removed, its accepted directions moved to RELEASE_PLAN.md "Planned directions" without sources. Keep it that way: no product names, links or comparisons in code, docs, commits or PRs.

## 2026-11-07 — Claude Code (token and reliability review)

- Owner asked to change only what saves tokens, simplifies work or adds reliability. Written up in [TOKEN_REVIEW.md](TOKEN_REVIEW.md), D-038; new tasks T-031–T-034 in Next.
- Measured our fixed prompt cost (~1.2k tokens for the coordinator, ~130 for a worker); the cost is in `wait`, `tasks` and resumed `read_task` answers. No code changed.

## 2026-11-07 — Claude Code (preview.27 released)

- PR #42 merged into `main` (5881844) after green CI on Linux and macOS; released as preview.27 (run 42353801652). Assets: the app zip, `update-darwin-arm64.json` and its `.sig`.
- This update itself may still need the old background client restarted by hand (the copy-command button in the error chip): the blocking restart dialog arrives with this version and works from the next update on. Not yet checked on the Mac.

## 2026-11-07 — Claude Code (restart the background client from the window)

- Owner: after an update the window said «В фоне старая версия клиента, перезапустите его» and asked for a terminal. Now the client reports its version. While it is older than the window, a modal dialog blocks the window with «Перезапустить» or «Выйти» (the owner asked for a blocking dialog instead of a banner, since the window cannot work with an old client). It asks first if tasks are running (D-037).
- Checked: Go tests with fake clients (order of stop and start, kept pause, refused or lingering shutdown, lock wait, no downgrade, confirmation, one restart at a time). On Linux: an old client built from `main` was replaced from a preview.27 window by the button in headless Chromium; the PID changed and the client was not paused. In the browser the dialog stays open on Esc and covers the tabs, the confirmation step shows (with a stubbed answer), «Выйти» sends the quit message to the app and leaves the client running. Not checked on the Mac (the Swift quit handler is new).
- Owner: keep to the Claude app style, the buttons became too big. Controls are back to 32 px (compact 28), the dialog follows Claude's alerts (16 px padding, leaving choice on the left, main action on the right), and a destructive button has red text on a soft red fill. Measured in the browser: only 32 and 28 px controls.
- Owner: the text in buttons sat high. Measured by pixels: 9 px above the capitals, 13 below. Buttons, tabs, select fields and inputs now get a 4 px top padding (`--am-text-nudge`), which gives 11 and 11. Checked with the Linux font (Inter); the Mac font (SF) has the same kind of offset in the owner's screenshot, but it was not measured on the Mac.

## 2026-11-07 — Claude Code (window style rules)

- Owner: gaps between buttons differ between the sidebar and the agent cards; the style is scattered. The stylesheet was rewritten on one set of tokens (D-036, [UI_STYLE.md](UI_STYLE.md)); dead rules from the old chat screen were removed; agent cards and server sections share `.am-card`.
- Checked by screenshots of every tab, a dialog and a menu in both themes at 1100 and 600 px, and by measuring control heights (36 and 32 only). Not checked on the Mac.
- Owner follow-ups: the server note moved to a right column; the server is «Запустить»/«Остановить» (not «Включить»/«Выключить») in the window and in error texts; dropdown menus now look like the Claude app (4 px inset, 32 px options, background only on hover or keyboard focus, thin accent check on the chosen option). Checked in headless Chromium, both themes, mouse and keyboard.

## 2026-11-07 — Claude Code (third night: preview.25, server setup)

- Released preview.25 (PR #40: error chip, outdated-client message, task list fix).
- T-015 first part on `claude/t015-server-setup`: `internal/broker` (hosted broker, pinned TLS, one-time invitations, device keys, revoke), the control command `server`, `/api/server*`, the «Сервер» tab, `status` broker state. D-033–D-035, Q-013, [BROKER.md](BROKER.md).
- Audit by two independent reviewers; all findings fixed (connection cap, LAN peers, restart/lock race, shutdown order, settings rollback, joins, durable writes, rate limit, names, timeouts, and window state issues). T-030 recorded for an older timeout issue. PR #41, release preview.26.
- Verified on Linux with tests and headless Chromium; not with two computers, a real LAN or on the Mac.

## 2026-11-07 — Claude Code with the owner (T-027 closed)

- The owner tested preview.24 on the Mac and said everything works. T-027 moved to Done on that report. Next: Q-012, then T-028.

## 2026-11-07 — Claude Code (second night: preview.24)

- From the owner's T-027 feedback: stop button like a chat (square, Esc, D-031), model choice by the coordinator with guidance in its instructions and skill (D-030), window fixes listed in HANDOFF; the window's client now allows tasks and resumes itself (D-029); Claude workers accept edits (D-028).
- Found while testing: a relative `--root` failed with a SQLite error in the coordinator; it is now made absolute.
- Cleanup (D-032): removed code nothing calls (one was an unused helper that released a reservation by PID) and the `experiments/` folder; links now point to commit `41e0e6e`. Persistent paths kept: Q-012 asks the owner about T-028.
- Verified on Linux with fake CLIs and headless Chromium; CI on Linux and macOS. Not verified on the Mac or with real models.

## 2026-11-07 — Claude Code with the owner (first T-027 run, preview.23)

- After the update, the old client from preview.22 was gone and no client ran in the default data directory; `start --claude-stream --allow-tasks` and the window's "Продолжить" fixed it. The app lives in `~/Applications`, not `/Applications`.
- With real models on the Mac: the Claude-app coordinator started a Codex task; Codex created the file, the run was verified, and the coordinator got the report through `wait`. A Claude worker found the Messenger tools through ToolSearch (Q-010 answered: no change needed), asked the owner twice, and the same session resumed after each answer from the window and reported.
- Found: a Claude worker cannot edit without an allow rule (Q-011); the window showed "Работает" for an unlaunched task, two Claude lines in the computer card, a long title overflowing the task list, and answers needed Cmd+Enter. Fixed on `claude/t027-window-fixes`. Still open: code blocks in worker text are shown raw; "Команда" rows need their command in the title; duration should count from launch; the window says "client unavailable" for any error.

## 2026-11-07 — Claude Code (release for T-027)

- The owner asked for a build to test and chose to merge into `main` and release preview.23, so the installed app can update itself.
- macOS CI was red on PR #36. Two causes were in tests: `/tmp` is a link on macOS, and a reservation check ran a moment too early. One was a product bug in the persistent Claude path: the loop could claim a second stream before the first had taken the exclusive startup lease, so the second message became uncertain. Reproduced on Linux under CPU load; the loop now starts one stream process at a time.

## 2026-11-06/07 night — Claude Code (T-022, T-024–T-026, T-029)

- The owner asked for autonomous work overnight; PR #35 (T-009) was cancelled and left as is.
- T-022: replies and sends are held until the run is verified.
- T-024: task core (projects, folders, tasks, runs, worker tools, verification, events). T-025: coordinator MCP with `wait`. T-026: worker profile and trust check.
- Real Codex 0.155.1 and Claude Code 2.1.319 ran the worker path against local fake model APIs. Found that Claude 2.1.319 defers MCP tools behind ToolSearch (Q-010).
- T-029: the new window from the approved mockup, checked in headless Chromium. Q-009 (how the window allows task launches) and D-027 recorded.
- All on `claude/task-core-night`, [PR #36](https://github.com/kolotiloff/kotel/pull/36). Next: T-027 on the Mac.

## 2026-11-06 — Claude Code with the owner (window direction)

- Agreed the future window with the owner on a mockup built from the real window files: an observation panel with a "Tasks" tab and coordinator status. Owner questions show as a yellow dot and inside the task's conversation, with an answer field only while the worker waits; the coordinator does not read that exchange. Recorded as D-024; added T-029.

## 2026-11-06 — Claude Code with the owner (Q-008 decided)

- The owner accepted the task model: D-021 (one task, one session; Claude-app coordinator with `wait`; clarifications resume the same task session; best-effort cleanup), D-022 (planning rules and parallelism live in each project's docs and the coordinator's judgement; no approval or worker limit in Messenger), D-023 (workers use their project's settings). Codex as coordinator deferred.
- D-004 partly, D-005 and D-016 superseded for new work; the first rule in `AGENTS.md` updated accordingly. Tasks T-024–T-028 added; T-009 superseded; T-021 and T-023 done.
- Next: T-022, then T-024.

## 2026-11-06 — Claude Code with the owner (T-023 on the Mac, Claude app)

- The owner ran the wait pilot in a local Claude Code-tab session. The coordinator waited 5 min in the foreground, woke by itself on each event, kept waiting after the owner wrote in between (the app moved the call to the background and it still woke the chat), lost nothing, and had no empty wake-ups. [Report](reports/2026-11-06-wait-pilot-claude-mac.md).
- Found: the Code tab did not load the project `.mcp.json`; `claude mcp add --scope local` in the test folder worked. README updated. Go was downloaded into `~/AgentMessengerTest/go-sdk` to build the probe.
- Next: Codex (app and CLI), then the owner decides Q-008.

## 2026-11-06 — Claude Code (T-023 wait pilot)

- Read the Codex review of RETHINK version 3 ([RETHINK_REVIEW_V3.md](RETHINK_REVIEW_V3.md)): better direction, pilot first. The owner agreed to start the pilot.
- Added `experiments/wait_probe`: a stdio MCP server with `wait` and `status`, a `send` command standing in for worker reports, a call log, progress notifications during long waits, and `setup.sh`, which prepares `~/AgentMessengerTest/pilot-coordinator` without touching global Claude or Codex settings.
- Verified on Linux without models (race tests, manual run). Codex config keys come from search results; the Codex docs were not reachable. Next: the owner runs the scenarios in the README on the Mac.

## 2026-11-06 — Codex (T-021 version 3 review)

- Reviewed `RETHINK.md` at `7d02b62` against the unchanged product code and official Claude Code/Codex documentation. Saved findings and all seven answers in [RETHINK_REVIEW_V3.md](RETHINK_REVIEW_V3.md), including convenience, illustrative token costs and effectiveness.
- Recommend a bounded task pilot, server-enforced approved plans, idempotent operations and replayable events. Within-task ask/answer still needs an explicit resume policy; actual desktop wait behavior is an acceptance gate. Q-008 remains pending.
- Native Mac arm64 `scripts/check.sh` passed on identical product code with Go 1.27.3, including all race tests; an initial restricted run could not access test sockets/process observations. Documentation only; no real models, product changes or releases.

## 2026-11-06 — Claude Code (RETHINK version 3)

- With the owner, replaced the proposal with version 3: the coordinator is the owner's own Claude/Codex chat with Messenger as MCP and a skill; one task = one new worker session; the coordinator waits with a blocking `wait` tool, which spends no tokens while open.
- Checked the Claude Code docs for waking an idle chat: cross-session messages, `asyncRewake` hooks and channels (research preview, terminal CLI) exist; none is needed for the first version.
- Q-008 rewritten with four owner decisions. Next: Codex review of version 3. No code changed.

## 2026-11-06 — Claude Code (RETHINK version 2)

- Checked the Codex review against the code: R2 (reply routed before verification), R3 (one request per attempt) and R4 (strict tool-sequence validators) are confirmed.
- Rewrote [RETHINK.md](RETHINK.md) as version 2: weaker ownership guarantee named plainly, provisional reports, one message per run, profile-aware validators, migration before removal, owner-only budget reset. Section 9 maps each finding to its change.
- Q-008 now lists the three decisions for the owner. Added T-022 (publish reply after verification), which is useful whatever Q-008 decides. No code changed.

## 2026-11-06 — Codex (T-021 review)

- Reviewed `RETHINK.md` against `59d58eb` on `claude/vigilant-darwin-34d88b`; findings and all five section 9 answers are in [RETHINK_REVIEW.md](RETHINK_REVIEW.md).
- Recommendation: accept direction with changes. Main gaps: escaped-descendant ownership, reports routed before verification, batching, worker validators and migration of existing owners. Q-008 remains pending; existing safety rules are unchanged.
- Mac arm64 `scripts/check.sh` passed with Go 1.27.3, including all race tests. Documentation only; no product changes, real-model runs or release.

## 2026-11-06 — Claude Code (rethink)

- Discussed the concept with the owner. Wrote [RETHINK.md](RETHINK.md): one-shot runs that resume a saved conversation instead of persistent processes, real tools for workers, questions to the owner. No code changed.
- Found while reading the code: the one-shot path already exists but keeps every session reserved after its first run; and every launch path strips the agent to `read_current`/`reply`, so no path can yet run a worker that edits files.
- Added Q-008 and T-021. Next: Codex review, then the owner's decision.

## 2026-11-06 — Claude Code (T-004 on the Mac)

- Released preview.21 from CI. The owner updated, logged in to a separate Codex profile and created a Codex session from the window. Real Codex answered both messages, with both turns verified.
- Found and fixed: the Codex setup from the window did not resume the paused queue. [PR #33](https://github.com/kolotiloff/kotel/pull/33).

## 2026-11-06 — Claude Code (releases from CI, T-006)

- The owner added the `SPARKLE_ED_PRIVATE_KEY` secret. Merged [PR #31](https://github.com/kolotiloff/kotel/pull/31) and started the first CI release, preview.20.
- T-006: a Codex session can be created from the window in one confirmed step. [PR #32](https://github.com/kolotiloff/kotel/pull/32).

## 2026-11-06 — Claude Code (incident: app would not open after reboot)

- preview.19 window failed with "environment must be an existing directory". The reservations pointed to `/private/tmp/am-claude-nee2aviw`, which macOS had deleted on reboot. The owner verified the evidence and moved the registry aside; the window works again with empty history.
- Added `recover-missing-root`, the window's refusal of temporary data directories, and a rule against `/tmp` data directories in acceptance runs. Fixed a CI race in the test helper that waited for the control socket. All of this is in [PR #31](https://github.com/kolotiloff/kotel/pull/31).

## 2026-11-06 — Claude Code (T-008)

- Persistent Claude streams now run in their own goroutines; the main loop no longer blocks on one. `current` became a job map, `stop-job` and shutdown stop every stream, and the limit is 4 concurrent streams. Test: two sessions, two processes, two turns each. [PR #31](https://github.com/kolotiloff/kotel/pull/31).

## 2026-11-06 — Claude Code (T-003)

- Found on real Codex 0.155.1 that `config/read` returns config keys in a different order on every call. Fingerprints are now taken over canonical JSON. Without this, every re-check would have refused the turn.
- The config is re-checked before every turn; a mismatch returns the unsent message to the queue. Added a schema version with refusal of newer databases. [PR #30](https://github.com/kolotiloff/kotel/pull/30).

## 2026-11-06 — Claude Code (T-005)

- Merged [PR #29](https://github.com/kolotiloff/kotel/pull/29) (T-002, T-007) after green CI.
- Reply routing between local agents with `MaxAutoReplyHops` = 3. The end-to-end test with fake Claude and fake Codex stops at the limit, with both owners still alive. [PR #30](https://github.com/kolotiloff/kotel/pull/30). Several Claude streams were split off as T-008.

## 2026-11-06 — Claude Code (T-007)

- `recover-codex`: two-phase retirement of an uncertain Codex setup after a proven reboot (same rule as `recover-stream`). Tests cover refusal on the same boot, with a live client, with a wrong confirmation, after a finished recovery, and resuming a half-done recovery. [PR #29](https://github.com/kolotiloff/kotel/pull/29).

## 2026-11-06 — Claude Code (T-002)

- Codex message delivery: owner controller, `codex_turns`, `RunTurn` with an early-event buffer and server-request handling, bound tools through SQLite. Tests with a fake app-server cover two turns, pause, and six failure modes. No model was called. [PR #29](https://github.com/kolotiloff/kotel/pull/29).
- Codex sessions are stored without a CLI path, so older clients cannot launch them.
- The owner reported a Mac freeze and reboot; no Mac action is needed for this work.

## 2026-11-06 — Claude Code (T-001)

- Installed Codex 0.155.1 from npm in the cloud session. Generated the app-server schema. Confirmed on the real binary that `thread/start` declares dynamic tools, needs no login and leaves no rollout for an empty thread.
- Implemented Codex session setup: an RPC client, the `codex_setups` table and `CreateCodexSession`, with tests. Fixed the windows test build and a socket-path limit in the test harness. `check.sh` and `check-builds.sh` pass. [PR #28](https://github.com/kolotiloff/kotel/pull/28).
- Next: T-002.

## 2026-11-06 — Claude Code

- Took over from Codex. Read the project; `scripts/check.sh` passes on Linux.
- Translated all documentation to English; added `AGENTS.md` (shared rules) and `CLAUDE.md` (imports it). [PR #26](https://github.com/kolotiloff/kotel/pull/26), merged.
- Closed draft PRs #2–#18 and gave the Russian ones English titles; their content is in `main`.
- Added the working documents: `docs/README.md`, `HANDOFF.md` (was `HANDOFF_CLAUDE.md`), `TASKS.md`, `DECISIONS.md`, `QUESTIONS.md`, this log.
- Next: T-001.

## 2026-11-05 – 2026-11-06 — Codex (summary)

Built the product from the first Go client to preview.19 in about 50 commits:

- persistent Claude with pause/resume, exact resume and recovery after a reboot;
- the background client;
- diagnostics (`doctor`, `check-cli`);
- the overview and timeline read APIs;
- the local UI with sending and a durable outbox;
- Mac preview packaging and install;
- CI on Mac and Linux;
- the native Mac shell and Sparkle updates from GitHub Releases;
- session setup and scoped launch from the window;
- Codex app-server preflight and turn guards.

Reports for each step are in [reports/](reports/). The handoff is in [HANDOFF.md](HANDOFF.md).

## 2026-11-06 — clickable window mockup

- Published a clickable mockup of the D-024 window (computers, task list with agent filter, task feed, answer field for an owner question). The owner approved it.
- Owner's note: the mockup is a layout reference only. T-029 builds on the program's existing styles and code, not on the mockup's code. Recorded in T-029 and D-024.

## 2026-11-06 — window mockup approved

- The owner approved the clickable window mockup after a series of changes: one working folder per computer (D-025) shown as a compact bar on the Agents tab with per-agent trust; sidebar agents with status dots and a "координатор" word; task rows in three lines (agent logo and name, title, coloured status with duration); agent filter as a dropdown; role tags next to names in the feed; no "·" separators; capitalised statuses; spacing from stylesheet tokens.
- The mockup is saved in [docs/mockups/2026-11-06-task-window.html](mockups/2026-11-06-task-window.html) so any agent can open it. It is a layout reference; T-029 builds on the program's own styles and code.

## 2026-11-06 — several projects (D-026)

- The owner wants to be able to run two games at once with two coordinator chats. Recorded as D-026: projects exist from the start (name, coordinator connection, folder per computer, tasks); agents are shared. The idea T-030 is folded into T-024, T-025 and T-029.
- The approved mockup now has a project switcher at the top of the sidebar ([docs/mockups/2026-11-06-task-window.html](mockups/2026-11-06-task-window.html)).

## 2026-11-08 — design drafts saved

- Saved the draft mockups that are still being agreed into `docs/mockups/` (settings dialog, per-card switch, Windows window without the system title bar) and wrote the points already agreed into T-061; added T-062 for the title bar. Nothing built; waiting for the owner's approval.

## 2026-11-08 — T-063 widths and empty-click

- The sidebar and the task list can be resized by dragging their edge (double click restores, width remembered). A click on empty sidebar space shows all computers' tasks again. Checked in headless Chromium against the page assets only; not in the native windows.

## 2026-11-08 — T-064 tab «Проект»

- The project's settings moved from the project list to a new tab «Проект» (D-071). The project list now holds only projects and «Новый проект». Ellipses dropped from all button labels. Checked in Chromium with a stubbed window API; not against a live client or in the native windows.

## 2026-11-08 — T-064 auto-save, T-065 project rename

- The «Проект» tab saves by itself and shows only errors; «Удалить проект» stands on the right; the folder label is «Папка проекта».
- A project can be renamed on the tab. Only the shown name changes (D-072); Q-019 asks whether a rename should reach other computers and the coordinator. Core and route tests added; the page checked in Chromium with a stubbed API, not against a live client.
- Owner idea recorded as T-066: the update offer as a blue button at the top right.

## 2026-11-08 — «Любые команды» text

- The explanation under «Любые команды» on the Agents tab is normal-size muted text, not a small hint (owner). Checked in Chromium.

## 2026-11-08 — T-067 Server tab, variant Б

- The owner chose variant Б: three cards in one column, the accept switch inside «Этот компьютер», the name saves by itself, no «Сохранить», «Проверить связь» or side note, one computer name. The owner also approved the agent cards with the per-card switch and the settings dialog (T-061, not built yet). Checked in Chromium with a stubbed API only.

## 2026-11-08 — T-066 update icon, version name

- An available update is a blue round arrow next to the version at the bottom of the sidebar (owner's variant А); tooltip names the version. The window shows «v0.41»; tags stay 0.0.0-preview.N (D-073, Q-020). Checked in Chromium with a stubbed status only.

- T-337: Both pinned Go 1.22.2 race runners reached the package timeout while still executing separate short SQLite tests. Allow 25 minutes per package on those runners. Current Go keeps its 15-minute budget. The paired Mac remote-update refusal was verified on builds 115 and 116.

- T-337: Reproduced the 1.0.12 missing-column failure on an activated project database and added the in-place upgrade for both the supervisor and worker entry points. The regression covers missing, partially present and manually repaired schema, durable remote task history, a new live measurement and clean project creation.

- T-337: Native signed 115 → 116 succeeded on Mac and Linux x64/ARM64; both Linux remote helpers completed and retained pairing. Both Windows runners stopped in the Python harness while decoding UTF-8 stdout as Windows-1252. Correct the harness and allow a checked draft to resume from its exact signed source revision.

- T-338: The owner clarified that even existing coordinators must eventually use the Kotel name. D-248 records the rollout and the conditions for retiring the transitional identifiers.

- T-337: Published Kotel 1.0.13, build 116, at 13:58 UTC on November 27 in the original repository. The [resumed workflow](https://github.com/kolotiloff/kotel/actions/runs/46011237589) verified the same signed assets on all five native targets. Both Linux remote updates retained pairing. Older stock Mac clients found the bridge on their original channel. Fleet installation and the repository rename are pending.

## 2026-11-30 · T-344 · Simplify queued owner message controls

Keep Send now visible and reveal Copy and the existing recall icon on hover or keyboard focus. Use the compact text size and center all actions vertically. Hide the timestamp until delivery and keep the existing rules for read aloud. See D-326.

Align all owner note statuses beneath their bubbles. Offer Copy while the status is visible, and keep the timestamp for the ordinary delivered row. Place the recall cross before the queue caption and shorten the unconfirmed-recall caption.
