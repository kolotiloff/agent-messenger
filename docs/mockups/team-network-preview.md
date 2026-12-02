# Team network settings preview

Issue #323. Run `node scripts/preview-window.cjs`, open the given address with `?team-preview=1`, then open Settings → Network.

- **My network** shows the two existing settings cards and a third card with the local computers.
- **Team → Gateway** asks for the team server address when creating a team on an existing gateway. An owner sees a reusable invitation in the gateway card with the existing copy icon. A joining network pastes the same link in Connection. The connected card displays the team name, gateway address and connection date.
- The team computer list represents membership and connection status. Task policy applies to the receiving computer and is independent of whether the computer is listed. The composer design shows only eligible online targets. Ask and Always allow determine whether a confirmation is needed.
- The proposed left sidebar lists network names as plain headings and aligns computer and task rows with their local equivalents. The proposed composer groups team computers after local ones.

[Screenshots](team-walkthrough)

Chromium verified the settings prototype, invitation copy interaction and stability, join and disconnect, and permission outcomes with intercepted requests. Composer and sidebar screenshots are visual mockups rendered with the application assets. Team settings state is simulated. The repository check script could not run because Go was unavailable on PATH.