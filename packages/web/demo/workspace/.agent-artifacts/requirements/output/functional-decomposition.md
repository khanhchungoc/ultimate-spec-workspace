---
type: breakdown
title: "Functional decomposition"
summary: "The functions of RoomFlow, grouped by epic."
updated: 2026-11-06
---

# Functional decomposition

```mermaid
flowchart LR
  app["RoomFlow"] --> booking["Room Booking"]
  app --> visitors["Visitor Check-in"]
  app --> admin["Approvals and Room Administration"]
  booking --> b1["Search, book, check in, release"]
  visitors --> v1["Register, send pass, welcome"]
  admin --> a1["Manage rooms, approve, report"]
```

| Area | Functions | Epic |
|---|---|---|
| Room Booking | Search, book, check in, release, change, repeat | [Room Booking](epic-01-room-booking/epic-01-room-booking.epic.md) |
| Visitor Check-in | Register, send pass, kiosk check-in, Host message, data deletion | [Visitor Check-in](epic-02-visitor-check-in/epic-02-visitor-check-in.epic.md) |
| Administration | Room catalogue, approvals, maintenance blocks, usage | [Approvals and Room Administration](epic-03-approvals-and-room-admin/epic-03-approvals-and-room-admin.epic.md) |
