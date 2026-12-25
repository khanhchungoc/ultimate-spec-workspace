# Welcome to the RoomFlow demo

This page is **Ultimate Spec Explorer** with sample files. RoomFlow is an invented product: a small app to book meeting rooms and welcome visitors.

> You can change every file here. The changes stay in this browser tab, and a page reload brings the original files back.

## Try these steps

1. In the sidebar, look at **Specs** below the files. It shows the epics and stories as a tree, each with its state.
2. Select an epic to open its **board**. Select a card to open the story, then press Back.
3. Open the [Room Booking epic](.agent-artifacts/requirements/output/epic-01-room-booking/epic-01-room-booking.epic.md) and select any text, table, or list to edit it.
4. Press `Ctrl+L` and type a word to find it in all files.

## What is inside

The files sit in `.agent-artifacts/requirements/`: inputs in `input/`, and results in `output/`.

| You want to see | Open this file |
|---|---|
| All requirement files | [Start page](.agent-artifacts/requirements/index.md) |
| The functions grouped by epic | [Functional decomposition](.agent-artifacts/requirements/output/functional-decomposition.md) |
| Notes from a discovery talk | [Room booking discovery](.agent-artifacts/requirements/output/elicitation/room-booking-discovery.elicitation.md) |
| The project scope with a timeline | [Vision and scope](.agent-artifacts/requirements/output/vision-scope.md) |
| A user story with acceptance criteria | [Check in to a booking](.agent-artifacts/requirements/output/epic-01-room-booking/003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) |
| A wireframe drawn with text characters | [My bookings](.agent-artifacts/requirements/output/epic-01-room-booking/wireframes/my-bookings.wireframe.md) |
| A wireframe as an HTML page | [Find a room](.agent-artifacts/requirements/output/epic-01-room-booking/wireframes/find-a-room.wireframe.html) |
| An interactive process flow | [Book a room](.agent-artifacts/requirements/output/epic-01-room-booking/diagrams/book-a-room-flow.html) |
| An interactive sequence diagram | [Visitor arrival](.agent-artifacts/requirements/output/epic-02-visitor-check-in/diagrams/visitor-arrival-sequence.html) |
| An interactive data model | [Room booking data model](.agent-artifacts/requirements/output/epic-03-approvals-and-room-admin/diagrams/room-booking-data-model.html) |
| A screen specification | [Kiosk check-in](.agent-artifacts/requirements/output/epic-02-visitor-check-in/kiosk-check-in.gui.md) |
| An API contract | [Bookings API](.agent-artifacts/requirements/output/epic-01-room-booking/bookings.api.md) |

## How the epics fit together

```mermaid
flowchart LR
  A["Room Booking"] --> B["Visitor Check-in"]
  A --> C["Approvals and Room Administration"]
  C --> A
```

## Use it with your own files

- **In the browser:** Open the [web app](https://khanhchungoc.github.io/ultimate-spec-workspace/) in Chrome or Edge and select a folder. Your files stay on your computer.
- **In VS Code:** Install [Ultimate Spec Explorer](https://marketplace.visualstudio.com/items?itemName=KhanhChu.ultimate-spec-browser).
