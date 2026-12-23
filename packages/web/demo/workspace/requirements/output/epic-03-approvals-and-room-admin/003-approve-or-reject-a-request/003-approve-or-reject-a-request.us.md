---
type: Requirement Story
domain: business
id: "003"
title: "Approve or reject a request"
epic: "Approvals and Room Administration"
status: Draft
priority: High
depends-on: [../002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md]
description: "Office Managers decide pending requests so Employees know if their large Room is confirmed."
tags: [requirement, user-story, business, screen, workflow, notification]
timestamp: "2026-11-23T09:00:00Z"
---

# 003 - Approve or reject a request

### Epic: Approvals and Room Administration

As an Office Manager, I want to approve or reject each request for my Office, so that large Rooms go to the right meetings.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A manager on leave leaves requests to expire. | High | Office Manager | Open |
| A01 | Assumption | One decision by one manager is enough. | Medium | Product team | Open |
| I01 | Issue | The rule for a stand-in manager is not agreed. | Medium | Product team | Open |
| D01 | Dependency | [Request approval](../002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md) creates the requests. | High | Product team | Open |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The user has the Office Manager role for the Office of the Room. |
| PR02 | At least one request has the state "Pending approval". |

---

### Workflow/Activity Diagram
- [Approval flow](../diagrams/approval-flow.html)

```mermaid
stateDiagram-v2
  [*] --> Pending: Send request
  Pending --> Approved: Approve
  Pending --> Rejected: Reject with reason
  Pending --> Withdrawn: Employee withdraws
  Pending --> Expired: 48 hours or meeting start
  Approved --> [*]
  Rejected --> [*]
  Withdrawn --> [*]
  Expired --> [*]
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Approval inbox | [Approval inbox](../approval-inbox.gui.md) | List, detail and decision actions. |
| REF02 | Inbox layout | [Approval inbox wireframe](../wireframes/approval-inbox.wireframe.md) | Desktop and mobile layout. |

---

### Business Acceptance Criteria

**AC 1**: Approve a request

```gherkin
Given a pending request for a Room in the manager's Office
When the manager clicks "Approve"
Then the state changes to "Approved"
And the system creates a confirmed Booking for the held Slots
And the system sends the Employee a message with the Room, date and time
```

**AC 2**: Reject a request with a reason

```gherkin
Given a pending request for a Room in the manager's Office
When the manager clicks "Reject", enters "Room is needed for training" and clicks "Confirm rejection"
Then the state changes to "Rejected"
And the system releases the held Slots
And the Employee sees the reason in the request
```

**AC 3**: Reason is mandatory

```gherkin
Given the rejection dialog is open and the reason is empty
When the manager clicks "Confirm rejection"
Then the state does not change and the system shows: "Enter a reason for the rejection."
```

**AC 4**: Request already decided

```gherkin
Given a request that another manager decided or the Employee withdrew
When the manager clicks "Approve" or "Reject"
Then the system makes no change and shows: "This request is no longer pending."
```

**AC 5**: No self approval

```gherkin
Given the manager is also the Employee who sent the request
When the manager opens the request
Then the decision buttons are disabled and the system shows: "You cannot decide your own request."
```

**AC 6**: Wrong Office

```gherkin
Given a manager of the "South Office" and a request for a Room in the "North Office"
When the manager opens the request link
Then the system hides the request and shows: "You do not have permission to view this request."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Two-step approval. |
| OOS02 | Decisions from an email link without sign-in. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Audit | The system records the manager, decision, time and reason. |
| Notification | The Employee gets the message within 1 minute of the decision. |
| Mobile | The inbox and both actions work at 380 px width. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Who decides when the Office Manager is away? | Blocks refinement. Requests can expire. |
| Q02 | Can a manager change a decision? | This draft says no. |

Before refinement:

- [x] States agreed
- [ ] Stand-in manager rule agreed
- [ ] Notification text agreed

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-03-approvals-and-room-admin.epic.md) | AP-01, AP-02 and AP-03. |
| SRC02 | Invented for this demo. | Sample reason and Office names. |
