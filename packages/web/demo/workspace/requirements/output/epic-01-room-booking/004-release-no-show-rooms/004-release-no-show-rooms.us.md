---
type: Requirement Story
domain: business
id: "004"
title: "Release no-show rooms"
status: In Progress
priority: Medium
depends-on: [../003-check-in-to-a-booking/003-check-in-to-a-booking.us.md]
epic: "Room Booking"
description: "The system releases a Room when nobody checks in, so that other Employees can use it."
tags: [requirement, user-story, business, workflow, notification]
timestamp: "2026-11-24T11:15:00Z"
---

# 004 - Release no-show rooms

### Epic: Room Booking

As an Office Manager, I want the system to release Rooms that nobody uses, so that I can give other Employees more free Rooms.

---

### Business Rules

- BR-03: a Booking without Check-in is released 10 minutes after its start and becomes a No-show.
- The release job runs every minute.
- A release frees the remaining Slots of the Booking.

The job uses this decision table for each Booking that started 10 minutes ago or more.

| Input state | Observable condition | Selected path | Expected outcome |
|---|---|---|---|
| Confirmed | No Check-in recorded | Release | Status "No-show", Slots free, booker notified |
| Checked in | Check-in time recorded | Keep | No change |
| Cancelled | Status is "Cancelled" | Skip | No change |
| Confirmed, Office closed | Maintenance block covers the time | Cancel | Status "Cancelled", no No-show count |

---

### Risk, Assumption, Issue, Dependency (RAID) Log

| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A late Check-in and the job run at the same moment. | Medium | Delivery team | Open |
| A01 | Assumption | A release counts as one No-show for the booker. | Low | Office Manager | Open |
| D01 | Dependency | Check-in records exist. | High | Delivery team | Ready |

---

### Pre-conditions

| Pre-condition ID | Description |
|---|---|
| PR01 | The Booking started 10 minutes ago or more. |
| PR02 | The release job is running. |

---

### Workflow/Activity Diagram

- [Booking lifecycle](../diagrams/booking-lifecycle.html)

```mermaid
flowchart TB
  run["Job runs each minute"] --> due{"Started 10 min ago?"}
  due -->|"No"| wait["Wait for next run"]
  due -->|"Yes"| checked{"Checked in?"}
  checked -->|"Yes"| keep["Keep booking"]
  checked -->|"No"| release["Release room"]
  release --> notify["Notify booker"]
```

---

### Screen / API Specification References

| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | My bookings screen | [My bookings](../my-bookings.gui.md) | No-show badge |
| REF02 | My bookings wireframe | [Wireframe](../wireframes/my-bookings.wireframe.md) | Released state |
| REF03 | Bookings API | [Bookings API](../bookings.api.md) | Booking status values |

---

### Business Acceptance Criteria

**AC 1**: Release an unused Room

```gherkin
Given a Confirmed Booking with no Check-in
When 10 minutes pass after the start time
Then the Booking status changes to "No-show"
And the Room shows as free for the remaining Slots
And the booker gets the message: "This booking was released because no one checked in."
```

**AC 2**: Keep a checked-in Booking

```gherkin
Given a Booking with status "Checked in"
When the release job runs
Then the Booking is not changed
```

**AC 3**: Late Check-in after release

```gherkin
Given a Booking with status "No-show"
When the booker tries to check in
Then the system displays: "Check-in closed. The room was released as a no-show."
```

**AC 4**: Job failure and catch-up

```gherkin
Given the release job did not run for 5 minutes
When the job runs again
Then it releases each overdue Booking once
And it records the delay in the operations log
```

**AC 5**: Report access

```gherkin
Given a user without the Office Manager role
When the user opens the No-show list
Then the system displays: "You do not have access to the no-show list."
```

---

### Progress Checklist

- [x] Release job and status change
- [ ] Notification to the booker
- [ ] No-show list for the Office Manager

---

### Out of Scope

| OOS ID | Description |
|---|---|
| OOS01 | Penalties for repeated No-shows. |
| OOS02 | Usage charts. See [See room usage by office](../../epic-03-approvals-and-room-admin/005-see-room-usage-by-office/005-see-room-usage-by-office.us.md). |

---

### Non-functional Requirements

| Requirement | Description |
|---|---|
| Timeliness | A release happens within 1 minute after the 10-minute limit. |
| Reliability | Running the job twice has the same result as running it once. |
| Audit | Each release stores the Booking, time and reason. |

---

### Open Questions

| Question ID | Question | Impact |
|---|---|---|
| Q01 | Should the release limit differ for each Office? | Adds a setting for Facilities Admin. |

---

### Citations

| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Room Booking epic](../epic-01-room-booking.epic.md) | Rule BR-03 |
| SRC02 | [Check in to a booking](../003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) | Check-in window |
