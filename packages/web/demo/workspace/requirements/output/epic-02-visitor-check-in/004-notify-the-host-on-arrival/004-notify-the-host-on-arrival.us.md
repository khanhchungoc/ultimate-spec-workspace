---
type: Requirement Story
domain: business
id: "004"
title: "Notify the host on arrival"
status: Ready
priority: Medium
depends-on: [../003-check-in-at-the-kiosk/003-check-in-at-the-kiosk.us.md]
epic: "Visitor Check-in"
description: "The system tells the Host that the visitor arrived."
tags: [requirement, user-story, business, notification, workflow]
timestamp: "2026-11-24T14:00:00Z"
---

# 004 - Notify the host on arrival

### Epic: `Visitor Check-in`

As a Host I want to get a notice when my visitor checks in so that I can meet the visitor in the lobby quickly.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | The Host is in a meeting and misses the notice. | Medium | Product Owner | Mitigated |
| A01 | Assumption | Every Host has the mobile app or reads company email. | Medium | Facilities Admin | Open |
| D01 | Dependency | Story 003 records the arrival. | High | Delivery Team | Open |
| D02 | Dependency | The mobile push service is set up for RoomFlow. | Medium | Delivery Team | Open |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | A visit changed to the status "Checked in". |
| PR02 | The Host account is active. |

---

### Workflow/Activity Diagram
- [Visitor arrival sequence](../diagrams/visitor-arrival-sequence.html)

```mermaid
sequenceDiagram
  participant K as Kiosk
  participant R as RoomFlow
  participant H as Host
  participant D as Reception
  K->>R: Visitor checked in
  R-)H: Push and email
  alt Host answers
    H->>R: I am coming
    R-->>K: Show reply
  else No answer in 5 minutes
    R-)D: Ask reception to help
  end
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Kiosk check-in | [GUI Specification](../kiosk-check-in.gui.md) | The result screen shows the Host reply. |

---

### Notification Rules

| Host state | Observable condition | Selected path | Expected outcome |
|---|---|---|---|
| App installed | Push token exists | Push and email | Host sees reply buttons |
| No app | No push token | Email only | Email holds the reply link |
| No reply | 5 minutes pass without reply | Reception alert | Receptionist helps |
| Out of office | Host account is marked away | Reception alert at once | Receptionist helps |

---

### Business Acceptance Criteria

**AC 1**: Send the arrival notice

```gherkin
Given a visit changes to "Checked in"
When the system records the arrival
Then the Host receives a push notice and an email within 60 seconds
And the notice reads: "Your visitor has arrived at North Office."
```

**AC 2**: Host replies

```gherkin
Given the Host received an arrival notice
When the Host selects "I am coming"
Then the visit stores the reply and the time
And the kiosk shows: "Your host is coming."
```

**AC 3**: Host does not reply

```gherkin
Given 5 minutes passed since the notice and the Host did not reply
When the system checks open arrivals
Then the Receptionist of that Office receives: "A visitor is waiting in the lobby. The host has not replied."
```

**AC 4**: Delivery fails

```gherkin
Given the push service and the email service both return an error
When the system tries to notify the Host
Then the Receptionist receives: "We could not reach the host. Please call the host."
And the system records the failure in the notification log
```

**AC 5**: Reply from a different user

```gherkin
Given a user is not the Host of the visit
When the user opens the reply link
Then the system blocks the reply and shows: "This visit belongs to another host."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Text message or phone call notices. |
| OOS02 | Choosing a substitute host. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Timeliness | At least 99 percent of notices leave within 60 seconds. |
| Privacy | The lock screen notice does not show the visitor email or company. |
| Reliability | The system sends one notice per arrival, even after a retry. |
| Accessibility | Reply buttons have text labels. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Is 5 minutes the right wait before the reception alert? | Changes a timer value. Can be decided later. |
| Q02 | Should the Host be able to reply with a short custom message? | Adds a text field. Can be decided later. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Story 003](../003-check-in-at-the-kiosk/003-check-in-at-the-kiosk.us.md) | Arrival status and time. |
| SRC02 | [Epic](../epic-02-visitor-check-in.epic.md) | 60 second target. Invented for this demo. |
