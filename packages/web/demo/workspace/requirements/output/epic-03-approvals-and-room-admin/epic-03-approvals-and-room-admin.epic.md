---
type: Requirement Epic
domain: business
title: "Approvals and Room Administration"
status: draft
description: "Office Managers keep the room catalogue correct and decide requests for large rooms."
tags: [requirement, epic, business]
timestamp: "2026-11-09T09:00:00Z"
---

# Approvals and Room Administration

## Summary

Office Managers decide who can use large rooms. Facilities Admins keep the list of Rooms and Equipment correct. They also block Rooms for maintenance and read room usage for each Office.

This epic builds on [Room Booking](../epic-01-room-booking/epic-01-room-booking.epic.md). It does not change how an Employee books a small Room.

## Business Value

- Large rooms go to the meetings that need them.
- Employees stop booking Rooms that are broken or closed.
- Office Managers see which Offices need more or fewer Rooms.

## High-Level Requirements

- [ ] Maintain Rooms, capacity and Equipment for each Office.
- [ ] Ask for approval when a Room has more than 20 seats.
- [ ] Approve or reject each Approval request, with a reason for a rejection.
- [ ] Block a Room for a maintenance period.
- [ ] Show room usage by Office for a date range.

## Business Outcome

| Measure | Target after 3 months |
|---|---|
| Approval requests decided before the meeting starts | 95% or more |
| Bookings moved because a Room was out of order | 2 or fewer each month in each Office |
| Office Managers who check the usage view each month | All of them |

```mermaid
flowchart LR
  A["Set up Rooms"] --> B["Request large Room"]
  B --> C{"Manager decides"}
  C -->|Approve| D["Booking confirmed"]
  C -->|Reject| E["Slot released"]
  A --> F["Block for maintenance"]
  D --> G["Usage by Office"]
```

## User Stories

| Story | Status | Priority |
|---|---|---|
| [001 - Manage rooms and equipment](001-manage-rooms-and-equipment/001-manage-rooms-and-equipment.us.md) | In Review | High |
| [002 - Request approval for a large room](002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md) | Ready | High |
| [003 - Approve or reject a request](003-approve-or-reject-a-request/003-approve-or-reject-a-request.us.md) | Draft | High |
| [004 - Block a room for maintenance](004-block-a-room-for-maintenance/004-block-a-room-for-maintenance.us.md) | Waiting for facilities | Medium |
| [005 - See room usage by office](005-see-room-usage-by-office/005-see-room-usage-by-office.us.md) | Draft | Low |

## GUI Specifications

- [Room administration](room-administration.gui.md)
- [Approval inbox](approval-inbox.gui.md)

## API Specifications

* None for this epic. Booking contracts belong to Room Booking.

## Wireframes

- [Approval inbox (text)](wireframes/approval-inbox.wireframe.md)

## Diagrams

- [Room booking data model](diagrams/room-booking-data-model.html)
- [Approval flow](diagrams/approval-flow.html)

## Business Rules

| Rule | Statement |
|---|---|
| BR-01 | A Booking lasts 15 minutes to 4 hours. |
| BR-02 | An Employee has at most 5 future Bookings. A pending request counts as one. |
| BR-04 | A Room with more than 20 seats needs an Approval request. |
| AP-01 | A pending Approval request holds its Slots. |
| AP-02 | A request expires after 48 hours, or at the start of the meeting if that is earlier. |
| AP-03 | No person decides their own request. |

AP rules are local to this epic.

## Dependencies

- [002 - Book a room](../epic-01-room-booking/002-book-a-room/002-book-a-room.us.md) provides the Booking step.
- The facilities team must confirm the maintenance types before story 004 can start.

## Open Questions

- [ ] Can an Office Manager approve a request for another Office when the local manager is away?
- [x] Do pending requests count toward BR-02? Yes.

## Citations

- [Vision and Scope](../vision-scope.md)
- Invented for this demo.
