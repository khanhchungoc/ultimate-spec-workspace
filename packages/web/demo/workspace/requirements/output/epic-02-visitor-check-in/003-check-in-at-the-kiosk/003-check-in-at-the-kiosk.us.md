---
type: Requirement Story
domain: business
id: "003"
title: "Check in at the kiosk"
status: In Progress
priority: High
depends-on: [../002-send-visitor-pass-by-email/002-send-visitor-pass-by-email.us.md]
epic: "Visitor Check-in"
description: "A visitor checks in at the lobby kiosk with a Visitor pass."
tags: [requirement, user-story, business, screen, validation]
timestamp: "2026-11-18T08:45:00Z"
---

# 003 - Check in at the kiosk

### Epic: `Visitor Check-in`

As a Receptionist I want to let visitors check in at a kiosk so that I can spend my time on visitors who need help.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | The kiosk camera fails to read a dim phone screen. | Medium | Delivery Team | Mitigated |
| R02 | Risk | The next visitor sees details of the previous visitor. | High | Product Owner | Mitigated |
| A01 | Assumption | Each Office has one kiosk tablet with a camera and network access. | Medium | Facilities Admin | Open |
| D01 | Dependency | Story 002 issues the Visitor pass. | High | Delivery Team | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | A Facilities Admin has paired the kiosk with one Office. |
| PR02 | The visitor has a pass with the status "Sent". |

---

### Workflow/Activity Diagram
- [Visitor arrival sequence](../diagrams/visitor-arrival-sequence.html)

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Kiosk check-in | [GUI Specification](../kiosk-check-in.gui.md) | Scan, manual code, confirm and result screens. |
| REF02 | Kiosk check-in | [Wireframe](../wireframes/kiosk-check-in.wireframe.md) | Tablet and phone layouts and states. |

---

### Screen Sketch

```text
┌──────────────────────────────────────────┐
│          Welcome to North Office         │
│                                          │
│        ┌────────────────────────┐        │
│        │                        │        │
│        │   Hold your QR code    │        │
│        │     in this frame      │        │
│        │                        │        │
│        └────────────────────────┘        │
│                                          │
│         [ Type the pass code ]           │
│         [ Call reception     ]           │
└──────────────────────────────────────────┘
```

---

### Pass Routing Rules

| Input state | Observable condition | Selected path | Expected outcome |
|---|---|---|---|
| Good pass | Status "Sent", same Office, date is today | Confirm screen | Visitor checks in |
| Wrong day | Pass date is not today | Error screen | Visitor calls reception |
| Wrong Office | Pass Office differs from kiosk Office | Error screen | Kiosk names the right Office |
| Cancelled pass | Status "Cancelled" | Error screen | Visitor calls reception |
| Used pass | Status "Used" | Error screen | No second check-in |
| Unknown code | No pass matches the code | Retry screen | Up to 5 tries |

---

### Business Acceptance Criteria

**AC 1.1**: Check in with a QR code

```gherkin
Given a visitor has a pass for this Office and today
When the visitor scans the QR code and accepts the privacy notice
Then the system sets the visit status to "Checked in" with the current time
And the kiosk shows: "You are checked in. Your host is on the way."
```

**AC 1.2**: Check in with a typed code

```gherkin
Given the camera does not read the QR code
When the visitor types the 6-character pass code and accepts the privacy notice
Then the system sets the visit status to "Checked in"
```

**AC 2**: Pass for another day

```gherkin
Given the pass date is not today
When the visitor scans the pass
Then the kiosk blocks check-in and shows: "This pass is not for today. Please call reception."
```

**AC 3**: Pass for another Office

```gherkin
Given the pass belongs to a different Office
When the visitor scans the pass
Then the kiosk blocks check-in and shows: "This pass is for another office. Please call reception."
```

**AC 4**: Too many wrong codes

```gherkin
Given a visitor has typed 5 codes that match no pass
When the visitor types another code
Then the kiosk locks manual entry for 2 minutes
And the kiosk shows: "Too many tries. Please call reception."
```

**AC 5**: Kiosk is offline

```gherkin
Given the kiosk has no network connection
When a visitor tries to check in
Then the kiosk shows: "Check-in is offline. Please see reception."
And the kiosk stores no visitor data
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Badge printing. |
| OOS02 | Check-out when the visitor leaves. |
| OOS03 | Check-in without a registration. The Receptionist handles walk-in visitors. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Privacy | The kiosk returns to the start screen after 20 seconds without input. |
| Performance | The confirm screen appears within 2 seconds after a scan. |
| Accessibility | Buttons are at least 48 pixels high. Text contrast meets WCAG 2.2 AA. |
| Security | A kiosk can read only visits for its own Office. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | Must the kiosk offer a second language? | Adds a language selector. Can be decided later. |
| Q02 | Can a visitor check in more than 2 hours early? | Changes the routing rules. Can be decided later. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Story 002](../002-send-visitor-pass-by-email/002-send-visitor-pass-by-email.us.md) | Pass code format and states. |
| SRC02 | [Epic](../epic-02-visitor-check-in.epic.md) | BR-05. Invented for this demo. |
