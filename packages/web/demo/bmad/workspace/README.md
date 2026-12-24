# RoomFlow as a BMAD project

This is sample content in the BMAD Method layout. It is an example, not an official page of BMAD. RoomFlow is an invented app to book meeting rooms.

> You can change every file. A page reload brings the original files back.

## Try these steps

1. Select **Specs** in the sidebar, then select **Booking and Check-in** to open its board.
2. Open the [story plan](_bmad-output/initiative-roomflow/tickets/epic-booking-and-check-in/tickets/tickets.toml). **Cancel or change a booking** is a story card on the board of its epic, although it has no file yet.
3. Open the [result of check-in](_bmad-output/initiative-roomflow/tickets/epic-booking-and-check-in/tickets/story-check-in-result.md). Its `status` moves the story on the board.
4. Open the [architecture](_bmad-output/initiative-roomflow/arch-spine-roomflow/arch-spine-roomflow.md) to see its diagram.

## Folder layout

This is the BMAD 7 layout. The app also reads BMAD 6 and BMAD 4 projects.

| Folder or file in `_bmad-output/` | What it holds |
|---|---|
| `initiative-roomflow/` | The initiative, its PRD, architecture and specs without a ticket |
| `initiative-roomflow/tickets/` | `tickets.toml` with the epics, and one folder for each epic |
| `epic-*/tickets/` | `tickets.toml` with the stories, story files and result files |
| `backlog/` | Work without an epic |

## Learn more and use your own files

- Public repository: [bmad-code-org/BMAD-METHOD](https://github.com/bmad-code-org/BMAD-METHOD)
- In the browser: open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) in Chrome or Edge and select your project folder. Your files stay on your computer.
- In VS Code: install [Ultimate Spec Explorer](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser).
