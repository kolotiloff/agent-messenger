# Updates

Updates on Mac, Windows and Linux, and updates of another computer of the network. The programs receive signed builds from the public GitHub Releases of `kolotiloff/kotel`, the original repository formerly named `kolotiloff/agent-messenger`. No GitHub key or login is needed to download. Signing uses the existing release secret in GitHub Actions or the developer's Keychain; the sources and the app contain only the public Ed25519 verification key.

## Kotel transition (build 116)

1. Publish the signed bridge from the original repository at its existing address. Build 115 checks the full asset URLs. Publish its original manifest and archive names, and the historical direct downloads alongside the new Kotel downloads.
2. The bridge discovers releases using GitHub repository ID `1446727582`. It checks the release page and every asset against the same owner, repository name and tag. It understands the original name and `kolotiloff/kotel`. An unrelated repository at either address cannot supply the release listing.
3. Record each installed computer and VPS, OS, installation type, running client and update result. Include disconnected computers and separately installed windows. Verify project history, settings, MCP, network identity and reconnection on each. Queued, offline, downloaded-only or unknown results stay pending. Keep the old GitHub name until every installation runs the bridge and the owner gives the rename command.
4. At cutover, free the reserved name, rename the original repository and verify its numeric ID, history, CI, links, installer and signed update from the bridge. On failure pause deployment. A signed correction uses a higher build number. Preserve the original install roots, signing identity, service, MCP entries and user data during recovery.

If a native acceptance job needs a harness correction, keep the existing draft. Dispatch Release Kotel from main with the same version and build number and its signed 40-character source revision in `resume_revision`. This skips rebuilding and signing. Each runner checks the draft target, ancestry and signed manifest revision before exercising the previous installation. All five must succeed to publish those assets.

## What gets updated

On Mac, Sparkle 2.10.1 replaces the app and the embedded interface, then reopens it. New clients are started from an immutable copy of the binary outside the `.app`. When the window then sees an older background client, it asks it to restart once, by itself (D-091); the database, protective reservations and `active-runs.json` stay as they are. A client with running tasks refuses that restart, because a restart interrupts them and they are never repeated on their own. The window then says «Обновление ждёт задачи» and offers «Дождаться и перезапустить» (restart once the tasks end) or «Прервать и перезапустить» (T-123). Rollback to an older version is not offered. Unsaved input text may be lost when the window restarts.

Immediately before it asks the older client to stop, the Mac window records one `messenger_updating` event for coordinators on that Mac. If contact with all peers drops during the next two minutes and recovers within that period, the normal loss/back pair is skipped. A prolonged outage reports the usual loss event.

## Delivery

The Mac app checks GitHub Releases in the background, up to once every 30 minutes, and on a manual check from the app menu. When it finds a newer compatible release, the update arrow appears next to this computer's version at the bottom left. Press it to download and install through the window's update dialog. The Mac feed uses `update-darwin-arm64.json`, its `.sig` file and an archive named by its SHA-256. A release with an incomplete or corrupted set is rejected. The Windows and Linux windows follow the same check-then-download pattern.

For build 116 onward the release list comes from `https://api.github.com/repositories/1446727582/releases`. Only the release list uses the GitHub API (`api.github.com`), once per check. The updater orders that list by descending numeric preview build and requires the signed manifest version to match its release tag (D-194). The files are downloaded from the release's own download address (`github.com/kolotiloff/<repository>/releases/download/<tag>/<name>`, followed by GitHub’s file host); an asset whose address is anything else is refused. These downloads do not count against GitHub's limit of 60 API requests an hour per address. Before 2026-11-09 each check made three API requests, and the owner's computers behind one address used the limit up, so a manual check failed (T-103). When GitHub still refuses for that limit, the check says so with the time to try again («GitHub временно ограничил проверки…»; `update-fetch` returns `state: rate_limited` with `retry_at`) instead of a download failure.

Builds up to 0.100 stop at the first compatible release in the public list. This prevented discovery of 0.101 and 0.102 when GitHub put 0.99 first. Version 1.0 is offered through the normal in-app update: the original 0.99 and 0.101 clients both found and downloaded it on macOS, and the public channel was checked on all five targets.

The release workflow checks the public list in the order used by 0.99 for all five platforms. Its first eligible signed package must lead to build 101 or higher, where numeric sorting takes over. If an older entry blocks this route, the optional recovery switch can rename only the blocking 0.98 and 0.99 platform manifests to `archived-update-*.json` after verifying the destination. Installers, archives and signatures keep their original URLs. Restore a manifest by renaming the same release asset to its original name. A failed post-publication check can be rerun independently of signing and publishing.

The command contacts only the fixed repository over HTTPS. Only the exact API and GitHub asset CDN domains are allowed; redirects are restricted. Requests carry no account tokens, cookies, provider keys or the window's local key. Responses are limited in size and time. On a network error the UI reports a failure and does not present it as "no updates". The command does not contact the supervisor, models or the session database.

The JSON signature is verified before the archive is downloaded; then the OS, architecture, API, size and SHA-256 are checked. A version lower than the installed/saved one is not installed; a different package with the same version is rejected. A single file lock forbids parallel writes. The archive is immutable, and the signed metadata is switched with one atomic `current.json`. A network or signature error leaves the previous package in place. A corrupted `current.json` does not permit rollback to an old pair of files. For the first transition, the old local `manifest.json` + `manifest.sig` format is supported.

A local HTTP bridge with a separate window Bearer key hands the verified package to Sparkle. Sparkle additionally verifies the archive's EdDSA before unpacking. The dynamic XML is generated locally and is not a remote trusted feed. Checking, downloading, waiting and installing do not call models.

## Windows and Linux

The programs for Windows and Linux use the same channel and the same public key, built into the program (D-048). Each release has `update-windows-amd64.json`, `update-windows-arm64.json`, `update-linux-amd64.json`, `update-linux-arm64.json`, their `.sig` files, and a `<sha256>.zip` for each with only `messenger.exe` or `messenger` inside. `scripts/package-others.sh` builds the archives; the release job signs them on macOS with the same key and Sparkle's `sign_update` (`scripts/sign-other-updates.py`) and checks each signature against the public key before uploading.

The window (`messenger open`) checks when it opens and then every 30 minutes, in the background, without the Mac's `update-fetch` helper. «Обновиться» in the window:

1. checks the downloaded archive's size, SHA-256 and Ed25519 signature again;
2. unpacks the one program file and writes it next to the running one (`.<name>.update`);
3. runs it with `version` and requires the exact version, revision, system and architecture from the signed metadata;
4. replaces the program: on Linux one rename; on Windows the running file is renamed to `<name>.old` (or `.old-1`… if an older one is still running) and the new one takes its name; the leftovers are removed at a later start. A program installed with `messenger install` is installed as a new version folder next to the running one instead, while the background client keeps running from its own folder (T-107); a manual `messenger install` still needs the client stopped;
5. closes the page and starts the new program with the same arguments, which opens the window again.

Any failure before step 4 leaves the program untouched and removes the staged file. The background client and its tasks are not touched by the replacement; the new window then restarts an older client as on the Mac (D-091, T-123). The program must sit in a folder the user can write to.

### From another computer of the network (T-078, D-100, T-155, D-133)

The update control next to the installed version in a sidebar computer’s context menu asks that computer, through the broker's mailbox, to update itself (T-128; it asks for confirmation first). The coordinator's `update_messenger` does the same, for this computer or another of the network. It is offered only for a computer on line that reports its version (older ones would not answer). Running tasks are never interrupted. The computer answers at once: `queued` while a task still runs or waits (it takes no new tasks and shows «ждёт обновления»), refused on a Mac (open Kotel there and press «Обновиться»), when its window never recorded the program file (`program.json` in the data folder, written each time `messenger open` starts) or while another update runs; otherwise «updating». A queued request starts the helper as soon as no task still runs; blocked and interrupted tasks do not hold it. Its client then starts the hidden `_remote-update` command from that program file, detached. The helper checks the live tasks again, runs the same check and steps 1–4 above, restarts the background client from the installed program (the client's own shutdown command, then a start from a runtime copy; a pause stays), and writes `remote-update.json` (0600). Whichever client runs sends that result and removes the file; one that never appears is answered as failed after 30 minutes. If there is no newer release, the answer is «уже последняя версия», or a restart when the running client is older than the program file. The result appears as a dismissible notice above the conversation and as a `messenger_update` event for the coordinator. Nothing is retried on its own; `active-runs.json` and reservations are not touched.

Starting with 0.100, ask the coordinator to call `cancel_messenger_update` with the computer ID from `list_agents` to release a queued update. Wait for the `messenger_update` result before sending new work. The command refers to the exact observed request and leaves started installations and running tasks alone. The receiver must run 0.100 or newer. To cancel an automatic update or one requested by another computer, the broker must also be 0.100 or newer to carry the pending request ID. The original requester can use its saved ID on an older broker. An already-installed target or a signed check proving there is no newer release releases the pending update even while tasks still run.

Since 1.0.1, the receiver gives an accepted request five minutes to start installation. The deadline survives a client restart. Expiry releases the queue for new work and reports the reason. The owner can request the update again. Existing tasks and installations continue.

With the updated broker and windows, confirming an update changes its download arrow to a rotating circular arrow in connected windows as soon as the broker stores the request. Hover or focus the circular arrow to reveal the red cancel cross. Cancellation identifies that exact request. Once installation starts the circular arrow keeps rotating and its tooltip indicates installation. Reduced motion settings keep the circular arrow still. Reconnecting windows read the current snapshot. Older brokers use the existing presence refresh, and receivers before build 100 cannot accept remote cancellation.

Since 1.0.3, a confirmed result updates the notification and computer card together. A confirmed request stays cancellable while queued even if the device list is late. On supported Windows and Linux installations, **Automatic updates** in Settings lets that computer queue its own updates.

With T-240, a Windows or Linux window checks locally for the newly installed version, even while in the tray. When the background client answers with that newer version and the recorded program matches the signed update, the window closes and opens the new program. This step leaves the background client running. A window from a release before T-240 needs to be exited once via the tray and reopened from the installed program to enable this behavior.

On Windows, the update and the installer's handoff to the installed program start the desktop window without creating a Command Prompt.

## Releasing from GitHub Actions

The **Release Kotel** workflow ([release.yml](../.github/workflows/release.yml)) builds and signs from `main`. Enter the public version, increasing build number and release notes. Set `hold_draft` to keep the signed packages private after the native install checks.

The first stable release is **Kotel 1.0.20**, tag `v1.0.20`, build 249. The client, signed manifest and Mac bundle carry the sequence separately from the version. Sparkle and the installer use the signed sequence to prevent downgrades. Subsequent stable tags are ordered numerically by their version. A signed build must advance the sequence on every supported target.

### Updating from 1.0.19-preview.227

The installed 227 updater skips stable tags and rejects a stable manifest even when its signature is valid. Prepare `v1.0.19-preview.248` (build 248) from the same source first, with `hold_draft` enabled. Its legacy tag and manifest let 227 install it. Build 248 understands stable releases. Then prepare `v1.0.20` (build 249), also held as a draft. The native release jobs test 227 → 248 and 248 → 249 separately on all five targets, using the exact predecessor's updater and the signed candidate assets.

When publication is approved, publish the compatibility build first as a GitHub prerelease and leave it available for machines still on 227. It does not replace the latest installer. Then publish the verified `v1.0.20` draft. Machines installed directly from the 1.0.20 installer can skip the compatibility step. Subsequent stable releases use the usual latest public release as their predecessor.

1. **Checks.** It refuses any ref other than `main`, a malformed version, an existing tag and empty notes. Then it runs `scripts/check.sh`.
2. **Build.** It builds the app with `build-mac-app.sh` and runs the desktop lifecycle check.
3. **Signing.** It signs with `publish-local-update.py --key-file`.
   - The key comes from the repository secret `SPARKLE_ED_PRIVATE_KEY`.
   - The key is written to a `0600` temporary file and removed after signing.
   - Each signature (archive and manifest) is verified against `SUPublicEDKey` from the built app by `scripts/verify-update-signature` before anything is kept.
4. **Windows and Linux.** It signs the four update archives built on the Linux job (`scripts/sign-other-updates.py`, same key file, each signature checked).
5. **Publishing.** It uploads the full set to a draft. The publication job requires five successful native checks and an explicit dispatch without `hold_draft`.

The secret holds the Sparkle EdDSA key exported once from the developer's Keychain:

```sh
generate_keys --account agent-messenger-preview -x key.txt
```

Paste the contents of `key.txt` into Settings → Secrets and variables → Actions → `SPARKLE_ED_PRIVATE_KEY`, then delete the file. Anyone who can change workflows on `main` can use this secret, so keep write access to the repository limited.

## Preparing a release locally

```sh
SPARKLE_DIR=/absolute/path/to/sparkle \
  bash scripts/build-mac-app.sh /absolute/path/to/output 1.0.20 FULL_SOURCE_SHA 249
python3 scripts/publish-local-update.py /absolute/path/to/output \
  --sparkle /absolute/path/to/sparkle --notes /absolute/path/to/notes.txt \
  --directory /absolute/path/to/staging-channel
```

The script uses a separate Keychain account `agent-messenger-preview`, checks that the ZIP matches the bundle and creates `release-assets` next to the build. Only the three files from this folder are uploaded to the GitHub Release. Upload all files to a draft first, then publish. Do not upload the Keychain, source profiles, test databases, session logs or the internal `current.json`. Local publishing to the main channel remains a development method and a way to make the first transition from the old updater.

The local review build uses `KOTEL_LOCAL_DESKTOP_PREVIEW=1` and a separate bundle identifier, so it can run beside the installed Kotel. It displays the same public name and version. Review bundles cannot be staged as signed updates.

Sparkle is downloaded from the official release with a pinned checksum; its license is included. Python is needed only by the developer for publishing, not by the app. Ad-hoc signing of the Mac app does not replace Developer ID and notarization for distribution to other people's Macs.

## Tests and remaining stages

Transport tests cover a correct download, an allowed CDN redirect, a foreign domain, a wrong signature, corruption/truncation/size overrun, a repeated asset name, a missing signature, HTTP errors, rejection of version downgrade/conflict, preservation of the previous channel and blocking of a second writer. A shell test checks that the queue is preserved and that no models are started.

Local transitions between preview builds via Sparkle have been verified on the user's Mac. The public preview.12 → preview.13 transition on Mac has been accepted: [actual report](reports/2026-11-06-github-update-mac.md). Since then every release has been installed this way on the owner's Mac, Windows and Linux computers. Still missing: backup and rollback, and Gatekeeper/notarization on a clean Mac.

API contracts: [GitHub Releases](https://docs.github.com/en/rest/releases/releases), [downloading assets](https://docs.github.com/en/rest/releases/assets). Preparing a future public release does not mean all Kotel features are ready.

The preview.13 → preview.14 transition has also been [verified on Mac](reports/2026-11-06-github-update14-mac.md), with the queue and the previous background client preserved.

Starting with preview.15, the timer allows a deviation of up to 15 seconds. Automatic requests are limited to one run per 30 minutes (5 minutes before T-103); no parallel download is created. With automatic checking disabled, the manual menu command remains. This is a periodic check, not push: computer sleep, the network and an active installer may delay detection.

The preview.14 → preview.15 transition and a repeated automatic check without restart have been [accepted on Mac](reports/2026-11-06-github-update15-mac.md).
# Reopening the window during a download

The downloader may finish after the window has been closed. A new window does not take over its lock and does not treat a busy download as GitHub being unavailable: `update-fetch` returns `state: busy`, the window shows «Загружается обновление…» ("Downloading update…") and repeats the check after 5 seconds, for at most 5 minutes in a row. While the lock is held, the retry makes no network request. Once it is released, the downloader checks the signed channel in the usual way. A long wait offers an explicit retry. A verified available package remains available for installation. Download and signature verification errors are not masked as no internet connection.
