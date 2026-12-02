# Team network settings preview

Issue #323. Run `node scripts/preview-window.cjs`, open the printed address with `?team-preview=1`, then open Settings → Network.

- **My network** shows the two existing settings cards and a third card titled Computers on the network. Both rosters use the sidebar computer icons, regular card titles and existing settings spacing.
- **Team** starts with the network name and incoming-task policy. Its connection card uses the same segmented control and connected state as the existing server card. Connection accepts an invitation code or displays the gateway address and connection date. Gateway creates a team on an existing gateway and offers network invitations once connected. The bottom card lists computers by external network.
- The permission example shows the source network and task, with allow-once and deny actions.

[Six screenshots](team-network-preview.jpg)

Chromium verified both roster cards, keyboard tab navigation, the invitation form, gateway creation and invitation generation, invalid-link handling, the connected address and date, disconnection, and the three permission modes with intercepted browser requests. All team data is simulated and page-local. The repository check script could not run because Go was unavailable on PATH.