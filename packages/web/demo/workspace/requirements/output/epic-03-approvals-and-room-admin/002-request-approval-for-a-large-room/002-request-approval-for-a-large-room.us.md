---
type: Requirement Story
domain: business
id: "002"
title: "Request approval for a large room"
epic: "Approvals and Room Administration"
status: Ready
priority: High
depends-on: [../../epic-01-room-booking/002-book-a-room/002-book-a-room.us.md]
description: "Employees ask an Office Manager for a large Room and see the state of the request."
tags: [requirement, user-story, business, screen, workflow]
timestamp: "2026-11-16T09:00:00Z"
---

# 002 - Request approval for a large room

### Epic: Approvals and Room Administration

As an Employee, I want to send an Approval request for a large Room, so that my team meeting gets enough seats.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Pending requests can hold large Rooms for too long. | Medium | Office Manager | Mitigated |
| A01 | Assumption | Each Office has at least one Office Manager. | High | Facilities Admin | Validated |
| D01 | Dependency | [Book a room](../../epic-01-room-booking/002-book-a-room/002-book-a-room.us.md) provides the booking form. | High | Product team | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The Employee is signed in. |
| PR02 | The selected Room is Active and has more than 20 seats. |
| PR03 | The Employee has fewer than 5 future Bookings and pending requests. |

---

### Workflow/Activity Diagram
- [Approval flow](../diagrams/approval-flow.html)

```mermaid
sequenceDiagram
  actor E as Employee
  participant R as RoomFlow
  actor M as Office Manager
  E->>R: Send request with reason
  R->>R: Hold the Slots
  R-->>E: Show "Pending approval"
  R-->>M: Notify of new request
  M->>R: Approve or reject
  R-->>E: Send the decision
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Find a room | [Find a room](../../epic-01-room-booking/find-a-room.gui.md) | The booking step starts the request. |
| REF02 | Approval inbox | [Approval inbox](../approval-inbox.gui.md) | The request appears for the Office Manager. |
| REF03 | Inbox layout | [Approval inbox wireframe](../wireframes/approval-inbox.wireframe.md) | Request card content. |

---

### Routing decision table

| Input state | Observable condition | Selected path | Expected outcome |
|---|---|---|---|
| Small Room | Seats are 20 or fewer | Direct Booking | Booking is confirmed |
| Large Room | Seats are more than 20 and the start is more than 1 hour away | Approval request | State is "Pending approval" |
| Large Room, late | Seats are more than 20 and the start is 1 hour away or less | Block | Error message in AC 4 |
| Limit reached | 5 future Bookings and pending requests exist | Block | Error message in AC 3 |

If two block rows apply, the system shows the limit message first.

---

### Business Acceptance Criteria

**AC 1**: Send a request

```gherkin
Given an Employee selects a Room with 24 seats for a start more than 1 hour away
When the Employee enters the reason "Quarterly planning" and the attendee number 22 and clicks "Send request"
Then the system creates an Approval request with state "Pending approval"
And the system holds the selected Slots
And the system shows: "Request sent. An office manager will decide."
```

**AC 2**: Mandatory reason and attendee number

```gherkin
Given the reason is empty or the attendee number is 0 or more than the seats of the Room
When the Employee clicks "Send request"
Then the system does not send the request
And it shows the matching message: "Enter a reason for this request." or "Enter a number of attendees from 1 to the room capacity."
```

**AC 3**: Booking limit

```gherkin
Given the Employee has 5 future Bookings and pending requests
When the Employee clicks "Send request"
Then the system creates no request and shows: "You already have 5 upcoming bookings. Cancel one to continue."
```

**AC 4**: Too late to ask

```gherkin
Given the meeting starts in 1 hour or less
When the Employee clicks "Send request"
Then the system creates no request and shows: "Requests for large rooms close 1 hour before the start."
```

**AC 5**: Another request took the Slot

```gherkin
Given another Employee holds an overlapping Slot in the same Room
When the Employee clicks "Send request"
Then the system creates no request and shows: "This room is no longer free for the selected time."
```

**AC 6**: Withdraw a pending request

```gherkin
Given the Employee has a request with state "Pending approval"
When the Employee clicks "Withdraw request" and confirms
Then the state changes to "Withdrawn" and the system releases the Slots
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Weekly repeated requests for large Rooms. |
| OOS02 | Changes to a request after it is sent. The Employee withdraws it and sends a new one. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Consistency | Two users cannot hold the same Slot in the same Room. |
| Response time | The system confirms the request in 3 seconds or less. |
| Accessibility | Error messages are announced to screen readers (WCAG 2.2 AA). |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Must the Employee add catering needs? | The reason field covers it for now. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-03-approvals-and-room-admin.epic.md) | BR-02, BR-04, AP-01 and AP-02. |
| SRC02 | Invented for this demo. | The 1 hour cut-off. |
