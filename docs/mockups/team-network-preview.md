# Team network settings preview

Issue #323. Run `node scripts/preview-window.cjs`, open the printed address with `?team-preview=1`, then open Settings → Network and scroll to Team.

Create a team with a name and the address of an existing gateway. Generate an invitation and copy it. In a separate preview window, choose Join team and paste the invitation. Team actions use local demonstration state. The existing network connection is represented by a fixture.

[Five screenshots](team-network-preview.jpg)

Chromium verified the opt-in gate, creation, invitation, invalid-link handling, joining and disconnecting, with no network settings writes. The preview was exercised using intercepted browser requests. WebKit launch and loopback binding were blocked in the local sandbox. The repository check script could not run because Go was unavailable on PATH.