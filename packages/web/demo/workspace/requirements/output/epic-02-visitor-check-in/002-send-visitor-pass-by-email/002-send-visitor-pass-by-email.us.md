---
type: Requirement Story
domain: business
id: "002"
title: "Send visitor pass by email"
status: In Progress
priority: High
depends-on: [../001-register-a-visitor/001-register-a-visitor.us.md]
epic: "Visitor Check-in"
description: "The system emails a Visitor pass so that the visitor can check in without help."
tags: [requirement, user-story, business, notification, integration]
timestamp: "2026-11-13T10:30:00Z"
---

# 002 - Send visitor pass by email

### Epic: `Visitor Check-in`

As a Host I want to send my visitor a pass by email so that I can let the visitor check in at the kiosk without help.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | A spam filter holds the pass email. | Medium | Facilities Admin | Open |
| A01 | Assumption | The visitor can show an email on a phone or a printed page. | Low | Product Owner | Validated |
| I01 | Issue | Some mail programs hide images, so the QR code does not show. | Medium | Delivery Team | In Progress |
| D01 | Dependency | Story 001 saves the visit. | High | Delivery Team | Ready |
| D02 | Dependency | The company email service accepts outgoing mail. | High | Facilities Admin | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | A visit exists with the status "Expected". |
| PR02 | The visit has a visitor email address. |

---

### Pass Content

- [x] Visitor name and Host name.
- [x] Office name, street address and visit date.
- [x] QR code and a 6-character pass code as text.
- [ ] Directions to the lobby.
- [ ] Link to the privacy notice.

---

### Workflow/Activity Diagram
- [Visitor arrival sequence](../diagrams/visitor-arrival-sequence.html)

```mermaid
stateDiagram-v2
  [*] --> Created
  Created --> Sent: email accepted
  Created --> Failed: email rejected
  Failed --> Sent: resend works
  Sent --> Used: visitor checks in
  Sent --> Cancelled: Host cancels
  Sent --> Expired: visit day ends
  Used --> [*]
  Cancelled --> [*]
  Expired --> [*]
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Register visitor | [GUI Specification](../register-visitor.gui.md) | Pass status badge and "Resend pass" button. |
| REF02 | Kiosk check-in | [GUI Specification](../kiosk-check-in.gui.md) | The kiosk reads the QR code or the pass code. |

---

### Business Rules

- BR-05: A Visitor pass is valid for one day and one Office.
- A pass code has 6 characters from A to Z and 2 to 9. It does not use O, I, 0 or 1.
- A new pass for the same visit cancels the previous pass.

---

### Business Acceptance Criteria

**AC 1**: Pass is sent after registration

```gherkin
Given a Host has registered a visitor with an email address
When the system saves the visit
Then the system sends the pass email within 2 minutes
And the visit shows the pass status "Sent"
```

**AC 2**: Host resends the pass

```gherkin
Given a visit has the pass status "Sent" and the visit date is today or later
When the Host selects "Resend pass"
Then the system sends a new pass and cancels the previous pass
And the system shows: "A new pass is on its way."
```

**AC 3**: Email service rejects the message

```gherkin
Given the email service rejects the pass email 3 times
When the last retry ends
Then the visit shows the pass status "Failed"
And the Host sees: "We could not email the pass. Check the address and resend it."
```

**AC 4**: Resend limit

```gherkin
Given the Host has resent the pass 3 times for one visit
When the Host selects "Resend pass"
Then the system blocks the action and shows: "You have reached the resend limit for this visit."
```

**AC 5**: Host cancels the visit

```gherkin
Given a visit has the pass status "Sent"
When the Host cancels the visit
Then the system cancels the pass
And the visitor receives an email with the subject "Your visit is cancelled"
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Sending the pass by text message. |
| OOS02 | Adding the pass to a phone wallet. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Delivery | The system retries a failed send after 1, 5 and 15 minutes. |
| Security | The QR code holds only a random token. It holds no personal data. |
| Accessibility | The email has a text version with the pass code. |
| Audit | The system records every send and resend with a time stamp. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Which languages must the pass email support at launch? | Changes the email templates. Can be decided later. |
| Q02 | Should the Host receive a copy of the pass email? | Changes recipients. Can be decided later. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Story 001](../001-register-a-visitor/001-register-a-visitor.us.md) | The visit holds the visitor email. |
| SRC02 | [Epic](../epic-02-visitor-check-in.epic.md) | BR-05. Invented for this demo. |
