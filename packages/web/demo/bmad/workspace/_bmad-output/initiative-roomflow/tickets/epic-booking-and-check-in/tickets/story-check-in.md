---
id: 3
type: story
title: "Check in to a booking"
parent: epic-booking-and-check-in
covers: [E01-REQ-03]
refined: true
---

# Check in to a booking

## Requirements

- **E01-REQ-03:** WHILE a booking starts within 10 minutes, the booking page shall show the Check in button.

## Acceptance Criteria

```gherkin
Scenario: Check in from My bookings
  Given a confirmed booking that starts in 10 minutes or less
  When the employee selects "Check in"
  Then the booking status changes to "Checked in"
  And the page shows "You are checked in."

Scenario: Check in from the door QR code
  Given a confirmed booking for this room
  When the employee scans the QR code at the door
  Then the booking page opens with the Check in button

Scenario Outline: Check-in window
  Given a booking that starts at 10:00
  When the employee opens the booking page at <time>
  Then the Check in button is <button>

  Examples:
    | time  | button |
    | 09:49 | hidden |
    | 09:50 | shown  |
    | 10:10 | shown  |
    | 10:11 | hidden |
```

## Check-in Flow

```mermaid
flowchart TD
  A[Open booking page] --> B{Starts within 10 minutes?}
  B -- No --> C[Button is hidden]
  B -- Yes --> D[Show Check in button]
  D --> E{Checked in before 10:10?}
  E -- Yes --> F[Status: Checked in]
  E -- No --> G[Room is released]
  G --> H[Send email to the employee]
```

## Check-in Screen

```text
┌────────────────────────────────────┐
│  RoomFlow              My bookings │
├────────────────────────────────────┤
│  Room Cedar, floor 3               │
│  10:00 to 11:00                    │
│  Sprint planning                   │
│                                    │
│  Room is released in 07:42         │
│                                    │
│  ┌──────────────────────────────┐  │
│  │           Check in           │  │
│  └──────────────────────────────┘  │
│  Cancel booking                    │
└────────────────────────────────────┘
```

## Verification

Run the test for this rule on the demo data.
