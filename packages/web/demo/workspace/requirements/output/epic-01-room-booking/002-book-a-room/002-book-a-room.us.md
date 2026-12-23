---
type: Requirement Story
domain: business
id: "002"
title: "Book a room"
status: Done
priority: High
depends-on: [../001-search-available-rooms/001-search-available-rooms.us.md]
epic: "Room Booking"
description: "An Employee books a free Room and gets a confirmation."
tags: [requirement, user-story, business, screen, api]
timestamp: "2026-11-12T10:30:00Z"
---

# 002 - Book a room

### Epic: Room Booking

As an Employee, I want to book a Room from the search results, so that I can hold the Room for my meeting.

---

### Business Rules

- BR-01: a Booking lasts 15 minutes to 4 hours.
- BR-02: an Employee has at most 5 future Bookings. A future Booking starts after the current time and is not cancelled.
- BR-04: Rooms with more than 20 seats need an Approval request.
- When two people select the same Slot, the first saved Booking wins.

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Two requests save the same Slot at the same time. | High | Delivery team | Mitigated |
| A01 | Assumption | A meeting title is visible to all Employees in the company. | Medium | Office Manager | Validated |
| D01 | Dependency | Room search returns the Room and time. | High | Delivery team | Ready |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Employee is signed in. |
| PR02 | The Employee selected a Room from the search results. |

---

### Workflow/Activity Diagram

- [Book a room flow](../diagrams/book-a-room-flow.html)
- [Booking lifecycle](../diagrams/booking-lifecycle.html)

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Find a room screen | [Find a room](../find-a-room.gui.md) | Booking panel with title and notes |
| REF02 | Bookings API | [Bookings API](../bookings.api.md) | Create a Booking |
| REF03 | Find a room wireframe | [Wireframe](../wireframes/find-a-room.wireframe.html) | Position of the booking panel |

---

### Business Acceptance Criteria

**AC 1**: Book a free Room

```gherkin
Given an Employee with fewer than 5 future Bookings
And a free Room with 20 seats or fewer
When the Employee enters a meeting title and selects "Book room"
Then the system saves the Booking with status "Confirmed"
And the system displays: "Room booked."
And the Booking appears in My bookings
And the system sends a calendar entry to the Employee
```

**AC 2**: The Room was taken

```gherkin
Given another Employee saved a Booking for an overlapping Slot
When the Employee selects "Book room"
Then the system does not save the Booking and displays: "This room was just booked. Choose another room or time."
And the search results refresh
```

**AC 3**: Booking limit

```gherkin
Given an Employee with 5 future Bookings
When the Employee selects "Book room"
Then the system displays: "You already have 5 future bookings. Cancel one to book again."
```

**AC 4**: Large Room

```gherkin
Given a Room with more than 20 seats
When the Employee selects "Book room"
Then the system does not confirm the Booking
And the system displays: "This room has more than 20 seats. Send an approval request to book it."
And the screen offers the action "Request approval"
```

**AC 5**: Missing title

```gherkin
Given an empty meeting title
When the Employee selects "Book room"
Then the system displays: "Enter a meeting title."
```

**AC 6**: Save failure

```gherkin
Given the booking service returns HTTP 503
When the Employee selects "Book room"
Then the system displays: "We could not save your booking. Try again."
And the system keeps the title and notes
```

---

### Definition of Done

- [x] Booking is saved once when the Employee selects the button twice
- [x] Calendar entry is sent
- [x] Approval path links to the approval story

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | Booking for another Employee. |
| OOS02 | Catering orders. |
| OOS03 | The approval decision. See [Request approval for a large room](../../epic-03-approvals-and-room-admin/002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md). |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Consistency | The system never saves two Bookings for the same Room and Slot. |
| Performance | 95% of saves finish in under 2 seconds. |
| Audit | The system records who created each Booking and when. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Do users need private meeting titles? | Changes what other Employees see. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Room Booking epic](../epic-01-room-booking.epic.md) | Rules BR-01, BR-02 and BR-04 |
| SRC02 | [Search available rooms](../001-search-available-rooms/001-search-available-rooms.us.md) | Input to this story |
