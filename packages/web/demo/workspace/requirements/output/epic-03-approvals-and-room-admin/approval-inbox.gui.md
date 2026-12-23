---
type: GUI Specification
title: "Approval inbox"
description: "Screen where an Office Manager reviews and decides Approval requests."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-24T09:00:00Z"
parent_epic: "Approvals and Room Administration"
---

# Approval inbox Specification

### Screen Title: Approval inbox

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| State filter | Radio Group | "Pending", "Decided", "All".<br>- Default: "Pending" | N/A |
| Request list | Table / Data Grid | Requester, Room, date, time, attendees and time left.<br>- Default: meeting start, earliest first<br>- States: loading, empty ("No requests to decide.") | N/A |
| Time left | Status Badge | Hours until the request expires.<br>- States: warning style and the word "Urgent" below 4 hours | N/A |
| Request detail | Panel | Reason, attendees, seats and other requests for the same time.<br>- Default: first request<br>- States: full screen on a phone | N/A |
| Approve | Button | Confirms the Booking.<br>- States: disabled for own request and for a request that is not pending | - Error (On Submit, Toast):<br>  1. "This request is no longer pending."<br>  2. "You cannot decide your own request." |
| Reject | Button | Opens the rejection dialog.<br>- States: same as Approve | N/A |
| Rejection reason | Text Area | Text that the Employee reads.<br>- Default: empty | - Required: Yes<br>- Rules: 5 to 200 characters<br>- Live Feedback: "{count}/200"<br>- Error (On Submit, Inline):<br>  1. If empty: "Enter a reason for the rejection."<br>  2. If shorter than 5: "Enter at least 5 characters." |
| Confirm rejection | Button | Saves the rejection and releases the Slots.<br>- States: loading while the system saves | - Error (On Async Response, Toast): "The decision was not saved. Try again." |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [002](./002-request-approval-for-a-large-room/002-request-approval-for-a-large-room.us.md) | Request list | New requests appear as pending | [Wireframe](./wireframes/approval-inbox.wireframe.md) |
| CHG02 | [003](./003-approve-or-reject-a-request/003-approve-or-reject-a-request.us.md) | Detail and dialog | Approve and reject actions | [Approval flow](./diagrams/approval-flow.html) |

---

## Assumptions & Open Questions

- **Assumptions**: A manager sees only the requests of their own Office.
- **Open Questions**: The stand-in manager rule is open.
