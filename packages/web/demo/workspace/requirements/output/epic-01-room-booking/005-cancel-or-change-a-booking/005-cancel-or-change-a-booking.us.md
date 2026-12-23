---
type: Requirement Story
domain: business
id: "005"
title: "Cancel or change a booking"
status: Ready
priority: Medium
depends-on: [../002-book-a-room/002-book-a-room.us.md]
epic: "Room Booking"
description: "An Employee cancels a Booking or changes its time, Room or title."
tags: [requirement, user-story, business, screen, api]
timestamp: "2026-12-02T08:45:00Z"
---

# 005 - Cancel or change a booking

### Epic: Room Booking

As an Employee, I want to cancel or change my Booking, so that I can free the Room when my plans change.

---

### Business Rules

- BR-01 applies to the new duration.
- A cancelled Booking does not count toward the 5 future Bookings of BR-02.
- A change to a Room with more than 20 seats needs an Approval request (BR-04).
- A change is all or nothing. When the new time is not free, the old Booking stays.

| Booking status | Cancel | Change |
|---|---|---|
| Confirmed, before start | Yes | Yes |
| Checked in | Yes, ends the Booking early | No |
| Completed, Cancelled or No-show | No | No |

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Calendar entries stay out of date after a change. | Medium | Delivery team | Open |
| A01 | Assumption | No reason is needed to cancel. | Low | Office Manager | Validated |
| D01 | Dependency | Booking creation and the calendar entry work. | High | Delivery team | Ready |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Employee is signed in. |
| PR02 | The Employee made the Booking. |

---

### Workflow/Activity Diagram

- [Booking lifecycle](../diagrams/booking-lifecycle.html)

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | My bookings screen | [My bookings](../my-bookings.gui.md) | Change and Cancel actions with a confirm dialog |
| REF02 | My bookings wireframe | [Wireframe](../wireframes/my-bookings.wireframe.md) | Cancel dialog |
| REF03 | Bookings API | [Bookings API](../bookings.api.md) | Change and cancel operations |

---

### Business Acceptance Criteria

**AC 1**: Cancel a future Booking

```gherkin
Given a Confirmed Booking that has not started
When the Employee selects "Cancel booking" and confirms
Then the status changes to "Cancelled"
And the Slots become free
And the system removes the calendar entry
And the system displays: "Booking cancelled."
```

**AC 2**: Change the time

```gherkin
Given a Confirmed Booking and a new time that is free
When the Employee saves the change
Then the system updates the Booking and the calendar entry
And the system displays: "Booking updated."
```

**AC 3**: New time is taken

```gherkin
Given the new time overlaps another Booking for the Room
When the Employee saves the change
Then the system displays: "This room is not free at the new time. Your booking is unchanged."
```

**AC 4**: Booking already ended

```gherkin
Given a Booking with status "Completed" or "No-show"
When the Employee tries to cancel it
Then the system displays: "You cannot cancel a booking that has ended."
```

**AC 5**: Change after Check-in

```gherkin
Given a Booking with status "Checked in"
When the Employee tries to change the time
Then the system displays: "You cannot change a booking after check-in. End it early instead."
```

**AC 6**: Not the booker

```gherkin
Given a Booking made by a different Employee
When an Employee sends a change request for it
Then the system rejects it with HTTP 403 and displays: "Only the person who booked this room can change it."
```

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | Cancellation of a whole weekly series. See [Repeat a booking weekly](../006-repeat-a-booking-weekly/006-repeat-a-booking-weekly.us.md). |
| OOS02 | Cancellation by an Office Manager. |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Performance | A cancel or change finishes in under 2 seconds. |
| Audit | The system keeps the old and new values of each change. |
| Accessibility | The confirm dialog moves focus to the safe action and closes with the Escape key. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Should attendees get a notice when the booker cancels? | Needs an attendee list, which does not exist yet. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Book a room](../002-book-a-room/002-book-a-room.us.md) | Booking rules reused on change |
| SRC02 | Invented for this demo | Cancel and change table |
