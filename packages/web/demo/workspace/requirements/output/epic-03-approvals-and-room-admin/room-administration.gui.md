---
type: GUI Specification
title: "Room administration"
description: "Screen to manage Rooms and Equipment, block Rooms and read usage."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-11T09:00:00Z"
parent_epic: "Approvals and Room Administration"
---

# Room administration Specification

### Screen Title: Room administration

The screen has two tabs: "Rooms" and "Usage".

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| Office filter | Dropdown / Select | Filters both tabs.<br>- Default: the user's own Office<br>- States: "All offices" is available on the Usage tab only | - Required: Yes |
| Room list | Table / Data Grid | Name, seats, Equipment and state. A mark shows Rooms with more than 20 seats.<br>- Default: sorted by name<br>- States: loading, empty ("No rooms in this office yet.") | N/A |
| Add room | Button | Opens the room form.<br>- States: hidden without the Facilities Admin role | N/A |
| Room name | Text Input | Name in the list and in search.<br>- Default: empty<br>- States: error outline | - Required: Yes<br>- Rules: 2 to 40 characters, unique in one Office<br>- Error (On Submit, Inline):<br>  1. If empty: "Enter a room name."<br>  2. If duplicate: "A room with this name already exists in this office." |
| Seats | Number Input | Capacity of the Room.<br>- Default: empty | - Required: Yes<br>- Rules: whole number from 1 to 200<br>- Error (On Blur, Inline): "Enter a number of seats from 1 to 200." |
| Equipment | Multi-Select | Screen, Video kit, Whiteboard, Speaker.<br>- Default: none | - Required: No |
| Retire room | Button | Stops new Bookings for the Room.<br>- States: shown for Active Rooms | - Error (On Submit, Banner): "Cancel or move the future bookings before you retire this room." |
| Block room | Button | Opens the block dialog.<br>- States: shown for Active Rooms | N/A |
| Block period | Date Range Picker | Start and end in steps of 15 minutes.<br>- Default: next full hour, 1 hour long | - Required: Yes<br>- Rules: end after start, start not in the past<br>- Error (On Submit, Inline):<br>  1. "The end time must be after the start time."<br>  2. "This room is already blocked for part of that time." |
| Block type | Dropdown / Select | Reason group for the block. The list is a placeholder.<br>- Default: none | - Required: Yes<br>- Error (On Submit, Inline): "Select a maintenance type." |
| Usage period | Date Range Picker | Period for the Usage tab.<br>- Default: last 30 days | - Required: Yes<br>- Rules: 12 months or less<br>- Error (On Submit, Inline): "Select a period of 12 months or less." |
| Usage table | Table / Data Grid | Bookable, booked and used hours, usage rate and No-shows.<br>- States: loading, empty ("No bookings in this period.") | N/A |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [001](./001-manage-rooms-and-equipment/001-manage-rooms-and-equipment.us.md) | Rooms tab | Room list and room form | [Data model](./diagrams/room-booking-data-model.html) |
| CHG02 | [004](./004-block-a-room-for-maintenance/004-block-a-room-for-maintenance.us.md) | Block dialog | Block a period and list affected Bookings | [Data model](./diagrams/room-booking-data-model.html) |
| CHG03 | [005](./005-see-room-usage-by-office/005-see-room-usage-by-office.us.md) | Usage tab | Usage by Room and by Office | [Epic](./epic-03-approvals-and-room-admin.epic.md) |

---

## Assumptions & Open Questions

- **Assumptions**: The screen is for desktop and tablet first. On a phone, each table row becomes a card.
- **Open Questions**: The maintenance type list waits for the facilities team.
