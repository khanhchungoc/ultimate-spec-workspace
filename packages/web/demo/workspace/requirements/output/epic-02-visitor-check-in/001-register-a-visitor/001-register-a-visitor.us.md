---
type: Requirement Story
domain: business
id: "001"
title: "Register a visitor"
status: Done
priority: High
epic: "Visitor Check-in"
description: "A Host registers a visitor before the visit so that the lobby is ready."
tags: [requirement, user-story, business, screen, validation]
timestamp: "2026-11-10T09:00:00Z"
---

# 001 - Register a visitor

### Epic: `Visitor Check-in`

As a Host I want to register a visitor before the visit so that I can welcome the visitor without delay at the Office.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A Host types a wrong email address and the pass never arrives. | Medium | Product Owner | Mitigated |
| A01 | Assumption | Every Host signs in with a company account. | Low | Facilities Admin | Validated |
| D01 | Dependency | The staff directory supplies the list of Offices for the Host. | Medium | Facilities Admin | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The Host is signed in and has the Host role. |
| PR02 | At least one Office is active. |

---

### Workflow/Activity Diagram
- [Visitor arrival sequence](../diagrams/visitor-arrival-sequence.html)

```mermaid
flowchart TD
  A["Host opens Register visitor"] --> B["Enter visitor details"]
  B --> C{"All checks pass?"}
  C -- No --> D["Show field errors"]
  D --> B
  C -- Yes --> E{"Same visit exists?"}
  E -- Yes --> F["Show duplicate message"]
  E -- No --> G["Save visit and create pass"]
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Register visitor | [GUI Specification](../register-visitor.gui.md) | Fields, checks and error messages. |
| REF02 | Register visitor | [Wireframe](../wireframes/register-visitor.wireframe.html) | Screen layout on desktop and mobile. |

---

### Screen Sketch

```text
┌──────────────────────────────────────────────┐
│ RoomFlow            Register a visitor       │
├──────────────────────────────────────────────┤
│ Visitor name *   [ Sample Visitor          ] │
│ Visitor email *  [ visitor@example.com     ] │
│ Company          [                         ] │
│ Office *         [ North Office         ▼  ] │
│ Visit date *     [ 2026-12-03              ] │
│ Arrival time *   [ 10:00                ▼  ] │
│                                              │
│            [ Cancel ]   [ Register visitor ] │
└──────────────────────────────────────────────┘
```

---

### Business Acceptance Criteria

**AC 1**: Register a visitor

```gherkin
Given the Host is on the Register visitor screen
When the Host enters all mandatory fields and selects "Register visitor"
Then the system saves the visit with the status "Expected"
And the system shows: "Visitor registered. We will email the pass."
And the visit appears in the Host's "My visitors" list
```

**AC 2**: Form input checks

```gherkin
Given the Host leaves a mandatory field empty or types a wrong format
When the Host selects "Register visitor"
Then the system blocks the save and shows field errors as listed in the [GUI Specification](../register-visitor.gui.md)
```

**AC 3**: Visit date in the past

```gherkin
Given the Host selects a visit date before today
When the Host selects "Register visitor"
Then the system blocks the save and shows: "Choose today or a later date."
```

**AC 4**: Duplicate visit

```gherkin
Given a visit exists with the same visitor email, Office and date
When the Host selects "Register visitor"
Then the system blocks the save and shows: "This visitor is already registered for this Office and date."
```

**AC 5**: User without the Host role

```gherkin
Given a signed-in user does not have the Host role
When the user opens the Register visitor address
Then the system shows: "You do not have permission to register visitors."
And the system saves no data
```

**AC 6**: Save fails

```gherkin
Given the server does not answer within 10 seconds
When the Host selects "Register visitor"
Then the system keeps the typed values on the screen
And the system shows: "We could not save the visit. Try again."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Registration of a group of visitors in one step. |
| OOS02 | Booking a room for the visit. See the Room Booking epic. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Performance | The save finishes within 2 seconds for 95 percent of requests. |
| Privacy | Only the Host and the Receptionist of the Office can see the visitor email. |
| Accessibility | Every field has a label. Errors are announced to screen readers. |
| Audit | The system records who created the visit and when. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Can an Employee without the Host role register a visitor for a colleague? | Changes permissions. Can be decided later. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-02-visitor-check-in.epic.md) | Invented for this demo. |
