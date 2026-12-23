---
type: GUI Specification
title: "Register visitor"
description: "Screen where a Host registers a visitor and follows the pass status."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-11T09:00:00Z"
parent_epic: "Visitor Check-in"
---

# Register Visitor Specification

### Screen Title: Register a visitor

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| Visitor name | Text Input | Full name shown on the pass and the kiosk.<br>- Default: empty<br>- States: enabled, error outline | - Required: Yes<br>- Rules: 2 to 80 characters<br>- Error (On Blur, Inline):<br>1. If empty: `"Enter the visitor name."`<br>2. If under 2 characters: `"Use at least 2 characters."` |
| Visitor email | Text Input | Address that receives the pass.<br>- Default: empty<br>- States: enabled, error outline | - Required: Yes<br>- Rules: email format, up to 254 characters<br>- Error (On Blur, Inline): `"Enter an email address like name@example.com."` |
| Company | Text Input | Organisation of the visitor.<br>- Default: empty | - Required: No<br>- Rules: up to 80 characters<br>- Live Feedback: `"{count}/80"` |
| Office | Dropdown | Office of the visit. Lists active Offices.<br>- Default: the Host's home Office | - Required: Yes<br>- Error (On Submit, Inline): `"Choose an office."` |
| Visit date | Date Picker | Day of the visit.<br>- Default: today | - Required: Yes<br>- Rules: today to 90 days ahead<br>- Error (On Change, Inline):<br>1. If in the past: `"Choose today or a later date."`<br>2. If too far ahead: `"Choose a date within 90 days."` |
| Arrival time | Dropdown | Expected arrival in 15 minute steps.<br>- Default: next step | - Required: Yes<br>- Error (On Submit, Inline): `"Choose an arrival time."` |
| Register visitor | Button (primary) | Saves the visit and starts the pass email.<br>- States: Enabled, Loading with spinner | - Error (On Async Response, Banner):<br>1. Duplicate: `"This visitor is already registered for this Office and date."`<br>2. Timeout: `"We could not save the visit. Try again."` |
| Cancel | Button (secondary) | Returns to "My visitors" and discards typed values. | - Required: No |
| My visitors | Table | Columns: visitor, Office, date, pass status.<br>- Empty state: "No visitors yet."<br>- Old rows show "Visitor removed" | - Rules: 20 rows per page, newest first |
| Pass status | Status Badge | Sent, Failed, Used, Cancelled or Expired. Each state has a text label. | - Not editable |
| Resend pass | Button | Sends a new pass. Visible when the date is today or later. | - Rules: up to 3 resends per visit<br>- Error (On Submit, Toast): `"You have reached the resend limit for this visit."` |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [001](./001-register-a-visitor/001-register-a-visitor.us.md) | Registration form | New form and visitor list. | [Wireframe](./wireframes/register-visitor.wireframe.html) |
| CHG02 | [002](./002-send-visitor-pass-by-email/002-send-visitor-pass-by-email.us.md) | Visitor list | Adds pass status and resend. | [Diagram](./diagrams/visitor-arrival-sequence.html) |
| CHG03 | [005](./005-delete-old-visitor-data/005-delete-old-visitor-data.us.md) | Visitor list | Shows "Visitor removed" for old visits. | [Wireframe](./wireframes/register-visitor.wireframe.html) |

---

## Assumptions & Open Questions

- **Assumptions**: A Host sees only the visits that the Host created.
- **Open Questions**: Should the Host be able to copy an earlier visit?
