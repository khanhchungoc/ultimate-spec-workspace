---
type: Requirement Story
domain: business
id: "003"
title: "Check in to a booking"
status: In Progress
priority: High
depends-on: [../002-book-a-room/002-book-a-room.us.md]
epic: "Room Booking"
description: "The person who booked a Room confirms arrival so that the Room stays reserved."
tags: [requirement, user-story, business, screen, api]
timestamp: "2026-11-18T14:00:00Z"
---

# 003 - Check in to a booking

### Epic: Room Booking

As an Employee, I want to check in to my Booking, so that I can keep the Room for my meeting.

---

### Business Rules

- The Check-in window opens 10 minutes before the start and closes 10 minutes after the start.
- BR-03: a Booking without Check-in is released 10 minutes after its start and becomes a No-show.
- Only the Employee who made the Booking can check in.
- Two methods exist: the button in My bookings and the QR code at the Room door.

```mermaid
stateDiagram-v2
  [*] --> Confirmed
  Confirmed --> CheckedIn: check in
  Confirmed --> NoShow: 10 min after start
  CheckedIn --> Completed: end time
  Completed --> [*]
  NoShow --> [*]
```

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Weak mobile signal near a Room blocks Check-in. | Medium | Office Manager | Open |
| A01 | Assumption | Each Room door shows one QR code. | Medium | Facilities Admin | Validated |
| I01 | Issue | Printed QR codes for one floor are not delivered. | Low | Facilities Admin | In Progress |
| D01 | Dependency | A Confirmed Booking exists. | High | Delivery team | Ready |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Booking status is "Confirmed". |
| PR02 | The Employee is signed in on the device. |

---

### Workflow/Activity Diagram

- [Booking lifecycle](../diagrams/booking-lifecycle.html)

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | My bookings screen | [My bookings](../my-bookings.gui.md) | Check in button and countdown |
| REF02 | My bookings wireframe | [Wireframe](../wireframes/my-bookings.wireframe.md) | Desktop, mobile and states |
| REF03 | Bookings API | [Bookings API](../bookings.api.md) | Check-in operation |

Mobile view at the Room door after a QR scan:

```text
┌────────────────────────────────────┐
│  RoomFlow              Check in    │
├────────────────────────────────────┤
│  Room Cedar, floor 3               │
│  10:00 to 11:00                    │
│  "Sprint planning"                 │
│                                    │
│  Room is released in 07:42         │
│                                    │
│  ┌──────────────────────────────┐  │
│  │           Check in           │  │
│  └──────────────────────────────┘  │
│  I will not come: Cancel booking   │
└────────────────────────────────────┘
```

---

### Business Acceptance Criteria

**AC 1**: Check in from My bookings

```gherkin
Given a Confirmed Booking that starts in 10 minutes or less
When the Employee selects "Check in"
Then the Booking status changes to "Checked in"
And the system displays: "You are checked in."
And the countdown disappears
```

**AC 2**: Check in from the door QR code

```gherkin
Given an Employee with a Confirmed Booking for this Room inside the Check-in window
When the Employee scans the QR code at the door
Then the app opens the Booking with the "Check in" button
```

**AC 3**: Too early

```gherkin
Given the start time is more than 10 minutes away
When the Employee tries to check in
Then the system displays: "Check-in opens 10 minutes before the start time."
```

**AC 4**: Too late

```gherkin
Given more than 10 minutes passed since the start and nobody checked in
When the Employee tries to check in
Then the system displays: "Check-in closed. The room was released as a no-show."
```

**AC 5**: Another person

```gherkin
Given a Booking made by a different Employee
When an Employee tries to check in to it
Then the system displays: "Only the person who booked this room can check in."
```

**AC 6**: Service failure

```gherkin
Given the check-in request returns HTTP 503
When the Employee selects "Check in"
Then the system displays: "We could not check you in. Try again."
And the Booking status stays "Confirmed"
```

---

### Progress Checklist

- [x] Button in My bookings
- [x] Time window rules
- [ ] Door QR code scan
- [ ] Reminder notification 5 minutes before the start

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | Check-in by presence sensors. |
| OOS02 | Check-in by a colleague on behalf of the booker. |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Performance | Check-in confirms in under 2 seconds. |
| Security | The QR code holds only the Room identifier. It grants no access without sign-in. |
| Accessibility | The countdown is available as text to screen readers. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Can a delegate check in for a manager? | Could add a new permission. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Room Booking epic](../epic-01-room-booking.epic.md) | Rule BR-03 |
| SRC02 | Invented for this demo | Window of 10 minutes before the start |
