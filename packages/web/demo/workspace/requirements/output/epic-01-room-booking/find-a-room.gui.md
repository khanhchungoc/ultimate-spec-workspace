---
type: GUI Specification
title: "Find a room"
description: "Search for free Rooms and book one from the results."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-11T09:30:00Z"
parent_epic: "Room Booking"
---

# Find a room Specification

### Screen Title: Find a room

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| Office | Dropdown / Select | Office to search.<br>- Default: The home Office of the Employee<br>- States: Enabled | - Required: Yes<br>- Error (On Submit, Inline): `"Choose an office."` |
| Date | Date Picker | Meeting date in Office time.<br>- Default: Today<br>- States: Past days disabled | - Required: Yes<br>- Error (On Submit, Inline): `"You cannot search for a time in the past."` |
| Start time | Dropdown / Select | Start on a 15-minute Slot.<br>- Default: Next free Slot | - Required: Yes<br>- Rules: :00, :15, :30 or :45<br>- Error (On Blur, Inline): `"Enter a start time on a 15-minute slot."` |
| Duration | Dropdown / Select | Meeting length.<br>- Default: 1 hour | - Required: Yes<br>- Rules: 15 minutes to 4 hours<br>- Error (On Change, Inline): `"Choose a duration from 15 minutes to 4 hours."` |
| Seats | Number Input | Smallest number of seats.<br>- Default: 4 | - Required: Yes<br>- Rules: 1 to 200<br>- Error (On Blur, Inline): `"Enter seats from 1 to 200."` |
| Equipment | Multi-Select | Screen, video camera, whiteboard, phone.<br>- Default: None | - Required: No |
| Search | Button | Runs the room search.<br>- States: Loading spinner and disabled while a search runs | - Error (On Async Response, Banner): `"Room search is not responding. Try again."` |
| Results | Card List | Free Rooms, smallest fit first. Shows name, floor, seats, equipment.<br>- States: Loading, Empty | - Empty: `"No rooms match. Try another time or fewer filters."` |
| Large room label | Status Badge | Shows "Needs approval" on Rooms with more than 20 seats. | N/A |
| Meeting title | Text Input | Booking panel field.<br>- Default: Empty | - Required: Yes<br>- Rules: 1 to 80 characters<br>- Live Feedback: `"{count}/80"`<br>- Error (On Submit, Inline): `"Enter a meeting title."` |
| Notes | Text Area | Optional notes for the booker. | - Required: No<br>- Rules: At most 500 characters |
| Repeat weekly | Checkbox | Creates a weekly series. Later release.<br>- Default: Off | - Rules: At most 5 future Bookings in total |
| Book room | Button | Saves the Booking.<br>- States: Changes to "Request approval" for large Rooms | - Error (On Async Response, Banner): `"This room was just booked. Choose another room or time."` |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [001](./001-search-available-rooms/001-search-available-rooms.us.md) | Filters and results | New screen | [Wireframe](./wireframes/find-a-room.wireframe.html) |
| CHG02 | [002](./002-book-a-room/002-book-a-room.us.md) | Booking panel | Add title, notes and Book room | [Flow](./diagrams/book-a-room-flow.html) |
| CHG03 | [006](./006-repeat-a-booking-weekly/006-repeat-a-booking-weekly.us.md) | Booking panel | Add Repeat weekly | [Wireframe](./wireframes/find-a-room.wireframe.html) |

---

## Assumptions & Open Questions

- **Assumptions**: The list shows at most 50 Rooms. Invented for this demo.
- **Open Questions**: Should the screen save favourite filters?
