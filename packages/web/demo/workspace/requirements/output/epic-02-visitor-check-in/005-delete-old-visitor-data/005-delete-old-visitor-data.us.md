---
type: Requirement Story
domain: business
id: "005"
title: "Delete old visitor data"
status: Refinement
priority: Medium
depends-on: [../001-register-a-visitor/001-register-a-visitor.us.md]
epic: "Visitor Check-in"
description: "The system deletes personal visitor data after 30 days."
tags: [requirement, user-story, business, permission, backend]
timestamp: "2026-12-01T11:15:00Z"
---

# 005 - Delete old visitor data

### Epic: `Visitor Check-in`

As a Facilities Admin I want to have old personal visitor data deleted automatically so that I can meet the company privacy rule without manual work.

---

### Risk, Assumption, Issue, Dependency (RAID) Log
| RAID ID | Type | Description | Impact | Owner | Status |
|---|---|---|---|---|---|
| R01 | Risk | Backups keep personal data longer than 30 days. | High | Facilities Admin | Open |
| R02 | Risk | The job deletes data that an open incident review needs. | Medium | Product Owner | Open |
| A01 | Assumption | The 30 days start on the visit date. | Medium | Product Owner | Open |
| D01 | Dependency | Story 001 stores the visitor data. | High | Delivery Team | Ready |

---

### Pre-conditions
| Pre-condition ID | Description |
|---|---|
| PR01 | The daily deletion job is switched on. |
| PR02 | Visit records exist with a visit date. |

---

### Data Handling

| Data item | Action after 30 days |
|---|---|
| Visitor name, email, company | Delete |
| Pass code and QR token | Delete |
| Email send log with addresses | Delete the addresses |
| Visit date, Office, Host, status | Keep for usage counts |

- [x] List the data items that hold personal data.
- [ ] Confirm the backup retention period.
- [ ] Decide who can place a legal hold.

---

### Workflow/Activity Diagram
- [Visitor arrival sequence](../diagrams/visitor-arrival-sequence.html)

```mermaid
gantt
  title Retention of one visit
  dateFormat YYYY-MM-DD
  section Visit
    Pass is active      :active, 2026-11-02, 1d
  section Retention
    Data is kept        :2026-11-03, 30d
    Data is deleted     :milestone, 2026-12-03, 0d
```

---

### Screen / API Specification References
| Reference ID | Screen / API Artifact | Reference | Story-Relevant Behaviour |
|---|---|---|---|
| REF01 | Register visitor | [GUI Specification](../register-visitor.gui.md) | Old visits show "Visitor removed" in "My visitors". |

---

### Business Acceptance Criteria

**AC 1**: Daily deletion

```gherkin
Given a visit date is more than 30 days in the past
When the deletion job runs at 02:00 Office time
Then the system deletes the visitor name, email, company and pass code
And the visit list shows "Visitor removed"
```

**AC 2**: Recent data stays

```gherkin
Given a visit date is 30 days ago or more recent
When the deletion job runs
Then the system keeps all data of that visit
```

**AC 3**: Job fails

```gherkin
Given the deletion job stops with an error
When the job ends
Then the Facilities Admin receives: "Visitor data deletion failed. It will retry in one hour."
And the system retries the job after 60 minutes
```

**AC 4**: Manual deletion request

```gherkin
Given a Facilities Admin finds a visit by visitor email
When the Admin selects "Delete personal data" and confirms
Then the system deletes the personal data of that visit at once
And the system shows: "Personal data deleted."
```

**AC 5**: User without the admin role

```gherkin
Given a signed-in user is not a Facilities Admin
When the user tries to delete personal data
Then the system blocks the action and shows: "Only a Facilities Admin can delete visitor data."
```

---

### Out of Scope
| OOS ID | Description |
|---|---|
| OOS01 | Deletion of employee account data. |
| OOS02 | A screen to change the 30 day period. |

---

### Non-functional Requirements
| Requirement | Description |
|---|---|
| Audit | The job records the run time and the number of deleted records. It records no names. |
| Security | Deleted data cannot be restored from the application. |
| Performance | One run handles 10,000 visits within 10 minutes. |
| Reliability | A second run on the same day changes nothing. |

---

### Open Questions
| Question ID | Question | Impact |
|---|---|---|
| Q01 | How long do backups keep visitor data? | Affects the privacy claim. Answer before the build starts. |
| Q02 | Do some Offices need a legal hold for incidents? | Adds a hold flag. Can be decided later. |

---

### Citations
| Source ID | Source | Relevant Evidence |
|---|---|---|
| SRC01 | [Epic](../epic-02-visitor-check-in.epic.md) | BR-06. Invented for this demo. |
| SRC02 | [Story 001](../001-register-a-visitor/001-register-a-visitor.us.md) | Visitor data fields. |
