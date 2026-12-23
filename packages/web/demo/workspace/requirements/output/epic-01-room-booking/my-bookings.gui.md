---
type: GUI Specification
title: "My bookings"
description: "List of the Employee's Bookings with check-in, change and cancel actions."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-19T10:00:00Z"
parent_epic: "Room Booking"
---

# My bookings Specification

### Screen Title: My bookings

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| Tabs | Tab Bar | "Upcoming" and "Past".<br>- Default: Upcoming | N/A |
| Booking count | Text | Shows "{n} of 5 future bookings". | - Rules: BR-02 limit of 5 |
| Booking list | Card List | Room, date, time, title, status. Sorted by start time.<br>- States: Loading, Empty | - Empty: `"You have no upcoming bookings."` |
| Status | Status Badge | Confirmed, Checked in, Completed, Cancelled, No-show, Waiting for approval. Text and colour. | N/A |
| Countdown | Text | Time left before release.<br>- States: Visible from the start time to 10 minutes after | N/A |
| Check in | Button | Confirms arrival.<br>- States: Enabled inside the Check-in window | - Error (On Async Response, Toast): `"We could not check you in. Try again."` |
| Change | Button | Opens date, time, duration, Room and title.<br>- States: Hidden after Check-in | - Error (On Submit, Banner): `"This room is not free at the new time. Your booking is unchanged."` |
| Cancel booking | Button | Opens the confirm dialog. | - Error (On Submit, Banner): `"You cannot cancel a booking that has ended."` |
| Confirm dialog | Modal dialog | "Cancel this booking?" with "Keep booking" and "Cancel booking". Focus starts on "Keep booking". | N/A |
| Series label | Status Badge | "Weekly" on dates of a series. Later release. | N/A |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [003](./003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) | List and Check in | New screen | [Wireframe](./wireframes/my-bookings.wireframe.md) |
| CHG02 | [004](./004-release-no-show-rooms/004-release-no-show-rooms.us.md) | Status badge | Add No-show | [Lifecycle](./diagrams/booking-lifecycle.html) |
| CHG03 | [005](./005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md) | Actions and dialog | Add Change and Cancel | [Wireframe](./wireframes/my-bookings.wireframe.md) |

---

## Assumptions & Open Questions

- **Assumptions**: The Past tab shows the last 90 days. Invented for this demo.
- **Open Questions**: N/A
