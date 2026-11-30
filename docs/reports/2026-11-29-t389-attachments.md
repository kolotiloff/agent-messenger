# T-389 attachment acceptance on macOS

The installed ARM64 Kotel client reported build 203 and revision `64bf6005c3e7a1f1ee59f1ca019de89cf61a14f4`. The delivery test ran against the source tagged for build 203, with selected paths supplied in place of the system dialog. It used a broker bound to IPv4 loopback and two fresh stores under `~/AgentMessengerTest/t389-203`. A fixture took each worker run intent and called the ordinary receipt-scoped MCP server. The test used no live agents or working conversations.

## Delivery

- WebKit clicked the ordinary composer's plus menu and its file and folder actions. The production attachment reader returned the bytes and relative paths through `/api/pick`. The window sent those bytes to `/api/task-start`, `/api/task-answer`, or `/api/task-note`.
- The control socket passed each request to the sender's store. The receiving store accepted the message over the test broker. The worker fixture called `read_task` with the run's receipt and opened the returned `attachment_paths` while the MCP connection was alive. An invalid receipt received an error with no paths. The private copies were removed when the MCP connection closed.
- The nested file and the separate file both matched at each stage. The empty subfolder was present. The SHA-256 of the three-byte `probe.bin` was `26a66b061e8f48f39927c312f25293959729eee95978e2892d49d3512a5cc092`. The SHA-256 of the three-byte `bundle/nested.bin` was `2408e793c71efae288868a98576ea180763fc5c825ec00021314dacc34f4561b`.

## Compatibility and limits

- A peer advertising build 119 caused HTTP 409 for a new task with attachments. A peer advertising build 142 caused HTTP 409 for an attached answer. Both refusals left the outbox empty. The build 119 control dispatcher from tag `v1.0.16-preview.119` also independently returned an unknown-command error over its local socket for both attachment commands.
- The production reader accepted 114,688 bytes and rejected 114,689 bytes with HTTP 422. It accepted a root folder with 63 files and rejected a root folder with 64 files with HTTP 422. The root folder counts toward the 64-entry limit.
- Build 203 left the reply composer warning visible after removing the item that exceeded the aggregate limit. The fix clears the warning once Send is available again. The pane fixture checks both the size and count cases, then sends the remaining file.

The focused picker, network and worker Go tests passed, including under the race detector. Chromium passed the complete pane fixture. WebKit passed the attachment assertions. Full WebKit reruns also encountered intermittent scroll and pane geometry assertions outside the attachment scenario.

## Remaining acceptance

The installed build opened the native macOS file picker from the plus menu. Automation located the fixture file, but the dialog did not confirm the selection. Complete file and folder selections using the native dialog, then repeat start, answer and continuation between two physical computers on a separate test network with dedicated data directories and a model-free worker. Verify the same bytes, empty folder, receipt isolation, and rejection by a real older peer if one is available.
