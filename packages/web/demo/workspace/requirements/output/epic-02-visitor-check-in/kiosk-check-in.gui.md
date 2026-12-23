---
type: GUI Specification
title: "Kiosk check-in"
description: "Lobby tablet screens where a visitor checks in with a Visitor pass."
tags: [requirement, gui-spec, screen]
timestamp: "2026-11-19T09:00:00Z"
parent_epic: "Visitor Check-in"
---

# Kiosk Check-in Specification

### Screen Title: Welcome

| UI Element | Component Type | Description | Validation |
|---|---|---|---|
| Office name | Heading | Name of the paired Office.<br>- Default: from kiosk pairing | - Not editable |
| QR scanner | Camera View | Reads the QR code on the pass.<br>- States: Scanning, Reading, Camera blocked | - Error (On Async Response, Banner): `"We could not read the code. Type your pass code."` |
| Type the pass code | Button | Opens manual entry.<br>- Minimum height 48 pixels | - Disabled during a lock |
| Pass code | Text Input | 6 characters, shown in capitals.<br>- Default: empty | - Required: Yes<br>- Rules: A to Z and 2 to 9, without O and I<br>- Error (On Submit, Inline):<br>1. No match: `"We did not find this code."`<br>2. After 5 tries: `"Too many tries. Please call reception."` |
| Confirm details | Summary Card | Visitor name, Host name and visit date. | - Error (On Selection, Banner):<br>1. Wrong day: `"This pass is not for today. Please call reception."`<br>2. Wrong Office: `"This pass is for another office. Please call reception."` |
| Privacy notice | Checkbox | Consent to store the visit for 30 days.<br>- Default: not selected | - Required: Yes<br>- Error (On Submit, Inline): `"Accept the privacy notice to check in."` |
| Check in | Button (primary) | Records the arrival.<br>- States: Disabled until consent, Loading | - Error (On Async Response, Banner): `"Check-in is offline. Please see reception."` |
| Result message | Status Panel | "You are checked in. Your host is on the way." Shows "Your host is coming." after a reply.<br>- Returns to start after 20 seconds | - Not editable |
| Call reception | Button | Alerts the Receptionist. Visible on every screen. | - Rules: one alert per 60 seconds |

---

## Screen Change Log

| Change ID | User Story | Changed Screen Area / Behaviour | Change Summary | Source / Reference |
|---|---|---|---|---|
| CHG01 | [003](./003-check-in-at-the-kiosk/003-check-in-at-the-kiosk.us.md) | All screens | New kiosk flow. | [Wireframe](./wireframes/kiosk-check-in.wireframe.md) |
| CHG02 | [004](./004-notify-the-host-on-arrival/004-notify-the-host-on-arrival.us.md) | Result screen | Shows the Host reply. | [Diagram](./diagrams/visitor-arrival-sequence.html) |

---

## Assumptions & Open Questions

- **Assumptions**: The kiosk runs in full screen mode and blocks other apps.
- **Open Questions**: Does the kiosk need a sound when a scan works?
