# Team network settings preview

Issue #323. The screenshots below record the approved prototype in `scripts/preview-team-network.cjs`. Open Settings → Network in the running application for the connected implementation. The [two-network acceptance report](../reports/2026-12-02-team-networks.md) includes instructions for reproducing the window scenario.

- **My network** shows the two existing settings cards and a third card with the local computers.
- **Team → Gateway** asks for the team server address when creating a team on an existing gateway. An owner sees a reusable invitation in the gateway card with the existing copy icon. A joining network pastes the same link in Connection. The connected card displays the team name, gateway address and connection date.
- The team computer list represents membership and connection status. Task policy applies to the receiving computer and is independent of whether the computer is listed. The composer design shows only eligible online targets. Ask and Always allow determine whether a confirmation is needed.
- The proposed left sidebar lists network names as plain headings and aligns computer and task rows with their local equivalents. The proposed composer groups team computers after local ones.

[Screenshots](team-walkthrough)

Chromium verified the settings prototype, invitation copy interaction and stability, join and disconnect, and permission outcomes with intercepted requests. Composer and sidebar screenshots are visual mockups rendered with the application assets. Those prototype measurements used simulated state.

Chromium measured the invitation hint at 13 CSS pixels, matching the existing device invitation. The link-to-hint gap is 12 CSS pixels and the bottom card inset is 16 CSS pixels. In the composer screenshot the gap below Team is 11.55 CSS pixels, compared with 12 between adjacent computer labels.

The team section in the composer mockup shows each network name on its own row and its computers beneath it. The computer rows use the same 24 px nesting inset as the sidebar. Chromium verified the group order and measured the inset.
