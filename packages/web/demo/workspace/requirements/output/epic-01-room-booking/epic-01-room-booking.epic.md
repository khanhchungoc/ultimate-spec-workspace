---
type: Requirement Epic
domain: business
title: "Room Booking"
status: in progress
description: "Employees find, book, use and release meeting rooms in any company office."
tags: [requirement, epic, business]
timestamp: "2026-11-09T09:00:00Z"
---

# Room Booking

## Summary

Employees find a free Room, book it, check in and release it when plans change. The system releases a Room when nobody arrives. The epic covers the web app and the mobile app.

## Business Value

- Employees stop walking the floors to find a free Room.
- Office Managers see Rooms that are booked but not used.
- The company gets more use from the Rooms it has.

## High-Level Requirements

- Search Rooms by Office, date, time, duration, seats and equipment.
- Book a Room in Slots of 15 minutes.
- Check in from the mobile app or from the QR code at the door.
- Release a Room 10 minutes after the start when nobody checks in.
- Cancel, change and repeat Bookings.

## Business Outcome

| Measure | Today (estimate) | Target after 3 months |
|---|---|---|
| Time to book a Room | 4 minutes | Under 1 minute |
| Booked Rooms that stay empty | 25% | Under 8% |
| Double bookings per month | 12 | 0 |

```mermaid
flowchart LR
  search["Search rooms"] --> book["Book a room"]
  book --> checkin{"Checked in?"}
  checkin -->|"Yes"| used["Room in use"]
  checkin -->|"No"| released["Room released"]
  book --> change["Cancel or change"]
  book --> repeat["Repeat weekly"]
```

## User Stories

| ID | Story | Status | Priority | Depends on |
|---|---|---|---|---|
| 001 | [Search available rooms](./001-search-available-rooms/001-search-available-rooms.us.md) | Done | High | - |
| 002 | [Book a room](./002-book-a-room/002-book-a-room.us.md) | Done | High | 001 |
| 003 | [Check in to a booking](./003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) | In Progress | High | 002 |
| 004 | [Release no-show rooms](./004-release-no-show-rooms/004-release-no-show-rooms.us.md) | In Progress | Medium | 003 |
| 005 | [Cancel or change a booking](./005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md) | Ready | Medium | 002 |
| 006 | [Repeat a booking weekly](./006-repeat-a-booking-weekly/006-repeat-a-booking-weekly.us.md) | Draft | Low | 005 |

### Delivery progress

- [x] Search and booking are live in the pilot Office
- [ ] Check-in from the door QR code
- [ ] Automatic release of no-show Rooms
- [ ] Cancel, change and weekly repeat

## GUI Specifications

- [Find a room](./find-a-room.gui.md)
- [My bookings](./my-bookings.gui.md)

## API Specifications

- [Bookings API](./bookings.api.md)

## Wireframes

- [Find a room (HTML)](./wireframes/find-a-room.wireframe.html)
- [My bookings (text)](./wireframes/my-bookings.wireframe.md)

## Diagrams

- [Book a room flow](./diagrams/book-a-room-flow.html)
- [Booking lifecycle](./diagrams/booking-lifecycle.html)

## Business Rules

| ID | Rule |
|---|---|
| BR-01 | A Booking lasts 15 minutes to 4 hours. |
| BR-02 | An Employee has at most 5 future Bookings. |
| BR-03 | A Booking without Check-in is released 10 minutes after its start and becomes a No-show. |
| BR-04 | Rooms with more than 20 seats need an Approval request. |

## Dependencies

- The Room list and equipment data come from [Manage rooms and equipment](../epic-03-approvals-and-room-admin/001-manage-rooms-and-equipment/001-manage-rooms-and-equipment.us.md).
- Large Rooms use [Request approval for a large room](../epic-03-approvals-and-room-admin/002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md).
- Employees sign in with the company account.

## Open Questions

| ID | Question | Impact |
|---|---|---|
| Q01 | Do public holidays differ for each Office? | Affects the weekly repeat story. |

## Citations

- Invented for this demo.
