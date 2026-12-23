---
type: Requirement Story
domain: business
id: "005"
title: "See room usage by office"
epic: "Approvals and Room Administration"
status: Draft
priority: Low
description: "Office Managers compare booked time, used time and No-shows for each Office."
tags: [requirement, user-story, business, screen]
timestamp: "2026-12-08T09:00:00Z"
---

# 005 - See room usage by office

### Epic: Approvals and Room Administration

As an Office Manager, I want to see room usage for each Office, so that I can decide if an Office needs more or fewer Rooms.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Managers read booked time as used time. | Medium | Product team | Mitigated |
| A01 | Assumption | Working hours are 08:00 to 18:00 on weekdays. | Medium | Office Manager | Open |
| D01 | Dependency | Check-in data exists from Room Booking. | High | Product team | Open |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The user has the Office Manager or Facilities Admin role. |
| PR02 | Bookings exist for the selected dates. |

---

### Workflow/Activity Diagram
- [Room booking data model](../diagrams/room-booking-data-model.html)

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Room administration | [Room administration](../room-administration.gui.md) | The "Usage" tab. |

---

### Definitions

| Term | Definition |
|---|---|
| Bookable time | Working hours of Active Rooms, minus maintenance blocks. |
| Booked time | Time of all Bookings that were not cancelled. |
| Used time | Time of Bookings that have a Check-in. |
| Usage rate | Used time divided by bookable time. |

Sample split of booked time in one month:

```mermaid
pie title Booked time in one month
  "Used with Check-in" : 72
  "No-show" : 11
  "Ended early" : 17
```

---

### Business Acceptance Criteria

**AC 1**: View usage

```gherkin
Given an Office Manager opens the "Usage" tab
When the manager selects the "North Office" and the last 30 days
Then the table shows one row for each Room with bookable, booked and used hours
And the table shows the usage rate and the number of No-shows
```

**AC 2**: Compare Offices

```gherkin
Given the manager selects "All offices"
When the report loads
Then the table shows one row for each Office with the same columns
```

**AC 3**: Date range limit

```gherkin
Given the selected range is longer than 12 months
When the manager clicks "Show usage"
Then the system shows no report and displays: "Select a period of 12 months or less."
```

**AC 4**: No data

```gherkin
Given no Booking exists in the selected range
When the report loads
Then the system shows: "No bookings in this period."
```

**AC 5**: Permission

```gherkin
Given a signed-in user with only the Employee role
When the user opens the "Usage" tab address
Then the system shows: "You do not have permission to see room usage."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Export to a file. |
| OOS02 | Names of the people who did not check in. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Privacy | The report shows totals only. It shows no person data. |
| Response time | A 12 month report appears in 5 seconds or less. |
| Accessibility | Every chart value is also in the table. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Do working hours differ by Office? | Changes the usage rate. |
| Q02 | Is data from before launch needed? | None exists. This draft assumes no. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-03-approvals-and-room-admin.epic.md) | Usage view by Office. |
| SRC02 | Invented for this demo. | Chart values. |
