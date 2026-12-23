---
type: Requirement Story
domain: business
id: "001"
title: "Search available rooms"
status: Done
priority: High
epic: "Room Booking"
description: "An Employee searches for free Rooms that match a time, a size and the equipment needed."
tags: [requirement, user-story, business, screen]
timestamp: "2026-11-10T09:00:00Z"
---

# 001 - Search available rooms

### Epic: Room Booking

As an Employee, I want to search for free Rooms by time, size and equipment, so that I can pick a Room that fits my meeting.

---

### Business Rules and Definitions

- Available means the Room has no Booking, Approval request hold or maintenance block in any Slot of the requested time.
- A Slot is 15 minutes. Start times fall on :00, :15, :30 or :45.
- BR-01: a Booking lasts 15 minutes to 4 hours.
- Results show the smallest Room that fits first. Rooms with the same size sort by name.

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Results can be out of date when two people search at the same time. | Medium | Delivery team | Mitigated |
| A01 | Assumption | Each Room belongs to one Office and has one seat count. | Low | Office Manager | Validated |
| D01 | Dependency | Room and equipment data exist. | High | Facilities Admin | Ready |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Employee is signed in. |
| PR02 | At least one Office has active Rooms. |

---

### Workflow/Activity Diagram

- [Book a room flow](../diagrams/book-a-room-flow.html)

```mermaid
sequenceDiagram
  participant E as Employee
  participant A as App
  participant S as Booking service
  E->>A: Enter date, time, seats
  A->>S: Request free rooms
  S-->>A: Rooms sorted by size
  A-->>E: Show result list
  E->>A: Select a room
```

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Find a room screen | [Find a room](../find-a-room.gui.md) | Search filters, result cards and field errors |
| REF02 | Find a room wireframe | [Wireframe](../wireframes/find-a-room.wireframe.html) | Layout for desktop and mobile |
| REF03 | Bookings API | [Bookings API](../bookings.api.md) | Room search operation |

---

### Business Acceptance Criteria

**AC 1**: Search returns matching Rooms

```gherkin
Given an Employee on the Find a room screen
And the Office, date, start time, duration and seats are filled in
When the Employee selects "Search"
Then the system lists each Room that is free for every Slot of that time
And the list shows the smallest Room that fits first
And each result shows the Room name, floor, seats and equipment
```

**AC 2**: Search input is checked

```gherkin
Given a start time that is not on a 15-minute Slot
When the Employee selects "Search"
Then the system blocks the search and displays: "Enter a start time on a 15-minute slot."
And the other field errors follow the linked [GUI Specification](../find-a-room.gui.md)
```

**AC 3**: Duration limit and past times

```gherkin
Given a duration of more than 4 hours
When the Employee selects "Search"
Then the system displays: "Choose a duration from 15 minutes to 4 hours."
And a start time in the past displays: "You cannot search for a time in the past."
```

**AC 4**: No Room matches

```gherkin
Given no Room is free for the requested time
When the search finishes
Then the system displays: "No rooms match. Try another time or fewer filters."
And the system keeps the filter values
```

**AC 5**: Sign-in and service failure

```gherkin
Given the session has expired or the room service does not answer within 5 seconds
When the Employee selects "Search"
Then an expired session displays: "Sign in to search for rooms."
And a service timeout displays: "Room search is not responding. Try again."
```

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | A floor plan map view. |
| OOS02 | Search across more than one Office in one request. |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Performance | 95% of searches return in under 1 second for an Office with 100 Rooms. |
| Accessibility | All filters work with a keyboard and have visible labels. |
| Time zone | Times show in the time zone of the selected Office. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Do users want to save a favourite search? | Possible later story. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Room Booking epic](../epic-01-room-booking.epic.md) | Rules BR-01 and the search requirement |
| SRC02 | Invented for this demo | Search filters and messages |
