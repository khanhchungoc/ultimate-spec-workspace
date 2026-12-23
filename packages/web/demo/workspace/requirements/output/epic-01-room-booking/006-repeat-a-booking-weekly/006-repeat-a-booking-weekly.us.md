---
type: Requirement Story
domain: business
id: "006"
title: "Repeat a booking weekly"
status: Draft
priority: Low
depends-on: [../005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md]
epic: "Room Booking"
description: "An Employee repeats a Booking each week for a short series."
tags: [requirement, user-story, business, screen]
timestamp: "2026-12-15T13:20:00Z"
---

# 006 - Repeat a booking weekly

### Epic: Room Booking

As an Employee, I want to repeat a Booking every week, so that I can hold the same Room for a regular meeting.

---

### Business Rules

- A series repeats on the same weekday, time and Room.
- Each date in a series counts as one future Booking. BR-02 limits the Employee to 5.
- Each date follows BR-03. A No-show releases only that date.
- A date that is not free is skipped only after the Employee confirms.

```mermaid
gantt
  title Example series of four weekly bookings
  dateFormat YYYY-MM-DD
  axisFormat %d %b
  section Room Cedar
  Week 1 booked   :done, w1, 2027-01-05, 1d
  Week 2 booked   :w2, 2027-01-12, 1d
  Week 3 skipped  :crit, w3, 2027-01-19, 1d
  Week 4 booked   :w4, 2027-01-26, 1d
```

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A series blocks popular Rooms for weeks. | Medium | Office Manager | Open |
| A01 | Assumption | The limit of 5 applies to series dates. | High | Office Manager | Open |
| D01 | Dependency | Cancel and change actions exist for a single Booking. | High | Delivery team | Open |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Employee is signed in. |
| PR02 | The Employee has fewer than 5 future Bookings. |

---

### Workflow/Activity Diagram

- [Book a room flow](../diagrams/book-a-room-flow.html)

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Find a room screen | [Find a room](../find-a-room.gui.md) | "Repeat weekly" option in the booking panel |
| REF02 | My bookings screen | [My bookings](../my-bookings.gui.md) | Series label on each date |
| REF03 | Find a room wireframe | [Wireframe](../wireframes/find-a-room.wireframe.html) | Booking panel |

---

### Business Acceptance Criteria

**AC 1**: Create a series

```gherkin
Given an Employee with no future Bookings and a free Room on 4 weekly dates
When the Employee selects "Repeat weekly" with 4 dates and saves
Then the system creates 4 Confirmed Bookings linked as one series
And the system displays: "4 bookings created."
```

**AC 2**: Some dates are taken

```gherkin
Given 1 of 4 weekly dates is not free
When the Employee saves the series
Then the system lists the taken date and displays: "1 date is already booked. Review the list before you save."
And the system saves nothing until the Employee confirms
```

**AC 3**: Series is above the limit

```gherkin
Given an Employee with 3 future Bookings
When the Employee asks for a series of 4 dates
Then the system displays: "A weekly series can have at most 2 dates. You have 3 future bookings."
```

**AC 4**: Cancel one date or the series

```gherkin
Given a series with 3 future dates
When the Employee selects "Cancel booking" on one date
Then the system asks to cancel "This date" or "All future dates"
And past dates stay unchanged
```

**AC 5**: Partial save failure

```gherkin
Given the booking service fails while it saves a series
When the failure happens
Then the system saves no date and displays: "We could not save the series. No bookings were created."
```

---

### Refinement Checklist

- [x] Limit of 5 applied to series dates
- [ ] Holiday calendar for each Office
- [ ] Rule for large Rooms that need an Approval request

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | Daily or monthly repeats. |
| OOS02 | Series for Rooms with more than 20 seats. |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Consistency | A series saves completely or not at all. |
| Performance | A series of 5 dates saves in under 3 seconds. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Should a series have its own limit, separate from BR-02? | Changes AC 3. |
| Q02 | How do public holidays affect a series? | Affects the date list. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Cancel or change a booking](../005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md) | Single-date actions |
| SRC02 | Invented for this demo | Weekly series idea |
