# Team network settings preview

Issue #323. Run `node scripts/preview-window.cjs`, open the printed address with `?team-preview=1`, then open Settings → Network.

- **My network** shows the editable network display name, all known local computers with online and offline status, and the existing connection controls.
- **Team** groups joining and creating a team into segmented tabs. Create a team with the address of an existing gateway, generate an invitation, and paste it into the join form in another preview window. Give that window a different local network name to see both names on the connected screen.
- **Access to this computer** offers deny, ask every time, and allow. The demonstration request shows the source network and task, with explicit allow-once and deny actions. Access applies to team tasks on the current computer. Project authorization is assumed by the demonstration.

[Six screenshots](team-network-preview.jpg)

Chromium verified keyboard tab navigation, network-name display, offline roster entries, team creation, invitation generation, invalid-link validation, joining, disconnecting, all permission modes, both approval outcomes and zero network settings writes. Browser requests were intercepted. The repository check script could not run because Go was unavailable on PATH. All team data is simulated and page-local.