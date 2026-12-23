---
type: Requirement Story
domain: business
id: "004"
title: "Block a room for maintenance"
epic: "Approvals and Room Administration"
status: Waiting for facilities
priority: Medium
depends-on: [../001-manage-rooms-and-equipment/001-manage-rooms-and-equipment.us.md]
description: "Facilities Admins block a Room for a period so nobody books a Room that is out of order."
tags: [requirement, user-story, business, screen, notification]
timestamp: "2026-12-01T09:00:00Z"
---

# 004 - Block a room for maintenance

### Epic: Approvals and Room Administration

As a Facilities Admin, I want to block a Room for a maintenance period, so that Employees do not meet in a Room that is out of order.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A block cancels meetings that people already planned. | High | Facilities Admin | Mitigated |
| A01 | Assumption | A block uses whole Slots of 15 minutes. | Low | Product team | Validated |
| I01 | Issue | The facilities team has not confirmed the maintenance types. | Medium | Facilities Admin | Open |
| D01 | Dependency | [Manage rooms and equipment](../001-manage-rooms-and-equipment/001-manage-rooms-and-equipment.us.md) provides the Room record. | High | Product team | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The user has the Facilities Admin role. |
| PR02 | The Room exists with state "Active". |

---

### Workflow/Activity Diagram
- [Room booking data model](../diagrams/room-booking-data-model.html)

```mermaid
journey
  title Block a room
  section Plan
    Pick room and period: 4: Facilities Admin
    Review affected bookings: 3: Facilities Admin
  section Apply
    Confirm the block: 4: Facilities Admin
    Get cancel message: 2: Employee
    Book another room: 3: Employee
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Room administration | [Room administration](../room-administration.gui.md) | The "Block room" dialog and the affected Booking list. |

---

### Business Acceptance Criteria

**AC 1**: Block a free period

```gherkin
Given the Room "Cedar" has no Booking between 09:00 and 12:00 tomorrow
When the admin blocks that period with the type "Repair" and clicks "Confirm block"
Then the system saves the block
And room search does not offer the Room for those Slots
```

**AC 2**: Block a period with Bookings

```gherkin
Given 2 Bookings overlap the period
When the admin clicks "Confirm block"
Then the system first lists both Bookings and shows: "2 bookings will be cancelled. The people who booked get a message."
And after the admin accepts, the system cancels both Bookings and sends the messages
```

**AC 3**: Invalid period

```gherkin
Given the end is the same as or earlier than the start
When the admin clicks "Confirm block"
Then the system saves nothing and shows: "The end time must be after the start time."
```

**AC 4**: Overlapping block

```gherkin
Given a block exists for the Room in part of the period
When the admin saves a second block for that period
Then the system saves nothing and shows: "This room is already blocked for part of that time."
```

**AC 5**: Remove a block

```gherkin
Given a block that has not ended
When the admin clicks "Remove block" and confirms
Then the Slots become free from now
And the system does not restore cancelled Bookings
```

**AC 6**: Save failure

```gherkin
Given the service does not answer within 10 seconds
When the admin clicks "Confirm block"
Then the system cancels no Booking and shows: "The block was not saved. Try again."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Automatic blocks from a building maintenance system. |
| OOS02 | Repeated maintenance plans. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Atomic change | The block and all cancellations succeed together or not at all. |
| Audit | The system records the admin, period, type and cancelled Bookings. |
| Accessibility | The dialog keeps keyboard focus and closes with the Escape key. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Which maintenance types does the facilities team use? | Waiting for facilities. The type list is not final. |
| Q02 | Must the message suggest another Room? | Adds work to the message only. |

Waiting for facilities:

- [ ] Maintenance type list
- [ ] Minimum notice before a planned block
- [x] Cancel rule for overlapping Bookings

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-03-approvals-and-room-admin.epic.md) | Scope of maintenance blocks. |
| SRC02 | Invented for this demo. | Types "Repair" and "Cleaning" are placeholders. |
