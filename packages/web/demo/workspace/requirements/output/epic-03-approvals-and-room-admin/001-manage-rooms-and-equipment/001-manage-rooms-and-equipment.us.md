---
type: Requirement Story
domain: business
id: "001"
title: "Manage rooms and equipment"
epic: "Approvals and Room Administration"
status: In Review
priority: High
description: "Facilities Admins keep Rooms, capacity and Equipment correct so Employees book the right Room."
tags: [requirement, user-story, business, screen]
timestamp: "2026-11-10T09:00:00Z"
---

# 001 - Manage rooms and equipment

### Epic: Approvals and Room Administration

As a Facilities Admin, I want to add and change Rooms and their Equipment, so that Employees book a Room that fits their meeting.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A capacity change can move a Room above 20 seats while Bookings exist. | Medium | Office Manager | Mitigated |
| A01 | Assumption | Each Room belongs to one Office. | Medium | Facilities Admin | Validated |
| I01 | Issue | Old floor plans list two Rooms with the same name. | Low | Facilities Admin | Open |
| D01 | Dependency | The list of Offices exists before Rooms are added. | High | Facilities Admin | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The user is signed in with the Facilities Admin role. |
| PR02 | At least one Office exists. |

---

### Workflow/Activity Diagram
- [Room booking data model](../diagrams/room-booking-data-model.html)

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Room administration | [Room administration](../room-administration.gui.md) | Room list, room form and Equipment list. |

The layout sketch below shows the desktop screen.

```text
┌──────────────────────────────────────────────────────────────┐
│ RoomFlow  Admin > Rooms                    [Facilities Admin]│
├──────────────────────────────────────────────────────────────┤
│ Office [North Office v]   Search [__________]   [+ Add room] │
├──────────────────┬───────┬──────────────────────┬────────────┤
│ Room             │ Seats │ Equipment            │ State      │
├──────────────────┼───────┼──────────────────────┼────────────┤
│ Cedar            │     6 │ Screen               │ Active     │
│ Harbour          │    24 │ Screen, Video kit    │ Active *   │
│ Lantern          │    10 │ Whiteboard           │ Retired    │
└──────────────────┴───────┴──────────────────────┴────────────┘
  * More than 20 seats: bookings need approval
```

---

### Business Acceptance Criteria

**AC 1**: Add a Room

```gherkin
Given a Facilities Admin opens the Room form for the "North Office"
When the admin enters the name "Cedar", 6 seats and the Equipment "Screen" and clicks "Save"
Then the system creates the Room with state "Active"
And the Room appears in the Room list and in room search
```

**AC 2**: Field validation

```gherkin
Given the admin leaves a mandatory field empty or enters a value outside its limits
When the admin clicks "Save"
Then the system does not save and shows the field errors from the [GUI Specification](../room-administration.gui.md)
```

**AC 3**: Room name is unique in one Office

```gherkin
Given a Room named "Cedar" exists in the "North Office"
When the admin saves a second Room named "cedar" in the same Office
Then the system does not save and shows: "A room with this name already exists in this office."
```

**AC 4**: Capacity crosses the approval limit

```gherkin
Given the Room "Lantern" has 10 seats and 3 future Bookings
When the admin changes the seats to 24 and clicks "Save"
Then the system shows: "Rooms with more than 20 seats need approval. Existing bookings stay confirmed."
And only Bookings created after the save need an Approval request
```

**AC 5**: Retire a Room with future Bookings

```gherkin
Given the Room "Cedar" has at least one Booking that starts after now
When the admin clicks "Retire room"
Then the system does not retire the Room and shows: "Cancel or move the future bookings before you retire this room."
```

**AC 6**: Permission

```gherkin
Given a signed-in user without the Facilities Admin role
When the user opens the Room administration address
Then the system hides all room data and shows: "You do not have permission to manage rooms."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Import of Rooms from a file. |
| OOS02 | Management of Offices. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Audit | The system records who changed a Room, when, and the old and new values. |
| Accessibility | All actions work with a keyboard and a screen reader (WCAG 2.2 AA). |
| Response time | The Room list for 200 Rooms appears in 2 seconds or less. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Must Equipment have a quantity? | The model stores a quantity. The screen can hide it. |

Review checklist:

- [x] Name, seats and Equipment rules agreed
- [x] Retire rule agreed
- [ ] Office Manager sign-off on the approval warning

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-03-approvals-and-room-admin.epic.md) | BR-04 and the scope of room administration. |
| SRC02 | Invented for this demo. | Room names and seat numbers. |
