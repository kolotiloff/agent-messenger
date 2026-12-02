# Team network settings preview

Issue #323. Run `node scripts/preview-window.cjs`, open the printed address with `?team-preview=1`, then open Settings → Network.

- **My network** shows the existing computer settings card first and the existing server connection card second. The third card lists the computers on this network with the same online and offline icons as the task sidebar.
- **Team** shows the network name and incoming-task policy as two aligned settings rows, then gateway setup or connection status, then the computers shared by other team networks. The roster groups computers by network and displays the same connection icons and labels as My network.
- The preview demonstrates deny, ask every time, and allow for the current computer. The sample confirmation displays the source network and task with allow-once and deny actions. Project authorization is assumed by the demonstration.

[Six screenshots](team-network-preview.jpg)

Chromium verified the original local card order, the appended local roster, the network name in Team, grouping of the external roster, offline entries, keyboard tab navigation, enrollment, invalid-link handling, disconnection, and permission choices with intercepted browser requests. All team data is simulated and page-local. The repository check script could not run because Go was unavailable on PATH.