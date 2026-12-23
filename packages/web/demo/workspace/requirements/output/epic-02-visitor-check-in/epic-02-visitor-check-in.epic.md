---
type: Requirement Epic
domain: business
title: "Visitor Check-in"
status: in progress
description: "Hosts register visitors, visitors check in at a kiosk, and hosts learn that they arrived."
tags: [requirement, epic, business]
timestamp: "2026-11-09T09:00:00Z"
---

# Visitor Check-in

## Summary

RoomFlow replaces the paper visitor book at each Office. A Host registers a visitor before the visit. The visitor receives a Visitor pass by email and checks in at a kiosk in the lobby. The Host receives a notice on arrival. The system deletes personal visitor data after 30 days.

## Business Value

- Visitors spend less time in the lobby.
- Receptionists type fewer details by hand.
- The company knows who is inside each Office during an emergency.
- The company keeps personal data only as long as it needs it.

## High-Level Requirements

- [x] A Host registers a visitor for one Office and one day.
- [ ] The visitor receives a Visitor pass with a QR code and a pass code.
- [ ] The visitor checks in at a kiosk without staff help.
- [ ] The Host learns about the arrival within 60 seconds.
- [ ] The system removes personal visitor data after 30 days.

## Business Outcome

| Measure | Target | How to measure |
|---|---|---|
| Median kiosk check-in time | Under 45 seconds | Kiosk event log |
| Visits registered before arrival | At least 85 percent | Visit records |
| Host notices delivered within 60 seconds | At least 99 percent | Notification log |
| Personal data older than 30 days | Zero records | Daily deletion report |

## Visitor Journey

```mermaid
journey
  title Visitor arrival
  section Before the visit
    Host registers the visitor: 4: Host
    Visitor reads the pass email: 4: Visitor
  section In the lobby
    Visitor scans the QR code: 5: Visitor
    Visitor accepts the privacy notice: 3: Visitor
    Host receives the arrival notice: 5: Host
  section After the visit
    System deletes personal data: 3: System
```

## User Stories

| ID | Story | Status | Priority |
|---|---|---|---|
| 001 | [Register a visitor](001-register-a-visitor/001-register-a-visitor.us.md) | Done | High |
| 002 | [Send visitor pass by email](002-send-visitor-pass-by-email/002-send-visitor-pass-by-email.us.md) | In Progress | High |
| 003 | [Check in at the kiosk](003-check-in-at-the-kiosk/003-check-in-at-the-kiosk.us.md) | In Progress | High |
| 004 | [Notify the host on arrival](004-notify-the-host-on-arrival/004-notify-the-host-on-arrival.us.md) | Ready | Medium |
| 005 | [Delete old visitor data](005-delete-old-visitor-data/005-delete-old-visitor-data.us.md) | Refinement | Medium |

## GUI Specifications

- [Register visitor](register-visitor.gui.md)
- [Kiosk check-in](kiosk-check-in.gui.md)

## API Specifications

- None for this epic.

## Wireframes

- [Register visitor (HTML)](wireframes/register-visitor.wireframe.html)
- [Kiosk check-in (text)](wireframes/kiosk-check-in.wireframe.md)

## Diagrams

- [Visitor arrival sequence](diagrams/visitor-arrival-sequence.html)

## Business Rules

- BR-05: A Visitor pass is valid for one day and one Office.
- BR-06: The system deletes personal visitor data after 30 days.

## Dependencies

- A company email service sends the pass.
- Each Office has one tablet in the lobby that runs the kiosk.
- The staff directory supplies Host names and notification addresses.

## Open Questions

- Does an Office need a printed badge for visitors?
- Does the company need a signed confidentiality form at some Offices?

## Citations

- Invented for this demo.
