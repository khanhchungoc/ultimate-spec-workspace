# RoomFlow as a BMAD project

This is sample content in the BMAD Method layout. It is an example, not an official page of BMAD. RoomFlow is an invented app to book meeting rooms.

> You can change every file. A page reload brings the original files back.

## Try these steps

1. Select **Specs** in the sidebar, then select **Booking and Check-in** to open its board.
2. Open the [epic breakdown](_bmad-output/planning-artifacts/epics.md). Each heading `Story 1.1` is a story card on the board of its epic.
3. Open the story [1.3 Check in to a booking](_bmad-output/implementation-artifacts/1-3-check-in-to-a-booking.md) and tick a task.
4. Open the [architecture](_bmad-output/planning-artifacts/architecture.md) to see its diagram.

## Folder layout

| Folder or file | What it holds |
|---|---|
| `_bmad-output/planning-artifacts/` | Brief, PRD, architecture and epics |
| `_bmad-output/implementation-artifacts/` | One file for each story that is in work, and `sprint-status.yaml` |

The app does not read `sprint-status.yaml` yet. It reads the `Status:` line of each story file. A story without a file has no status, so it shows under **Open**.

## Learn more and use your own files

- Public repository: [bmad-code-org/BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD)
- In the browser: open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) in Chrome or Edge and select your project folder. Your files stay on your computer.
- In VS Code: install [Ultimate Spec Explorer](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser).
