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
%%{init: {"themeVariables": {"fontSize": "20px"}, "flowchart": {"nodeSpacing": 12, "rankSpacing": 30, "wrappingWidth": 300, "padding": 10}}}%%
swimlane-beta LR
  subgraph Employee
    A([Open booking])
    F[Select Check in]
  end
  subgraph Page["Booking page"]
    B{Within<br/>10 min?}
    C[Hide button]
    E[Show button]
    K[Checked in]
  end
  subgraph Service["Booking service"]
    G{Still<br/>valid?}
    H{On time?}
    I[Save check-in]
    L{10:10<br/>passed?}
    M[Release room]
  end
  subgraph Mail["Email sender"]
    N[No-show email]
  end
  A --> B
  B -- No --> C
  B -- Yes --> E
  E --> F
  F --> G
  G -- No --> C
  G -- Yes --> H
  H -- Yes --> I
  I --> K
  H -- No --> L
  L -- Yes --> M
  M --> N
```

## Data Model

```mermaid
erDiagram
  EMPLOYEE ||--o{ BOOKING : has
  ROOM ||--o{ BOOKING : "is booked by"
  BOOKING ||--o| CHECK_IN : "is confirmed by"
  BOOKING ||--o{ NOTIFICATION : sends
  EMPLOYEE {
    int id PK
    string name
  }
  ROOM {
    int id PK
    string name
    int size
  }
  BOOKING {
    int id PK
    int room_id FK
    int employee_id FK
    string status
  }
  CHECK_IN {
    int booking_id FK
    datetime at
  }
  NOTIFICATION {
    int booking_id FK
    string kind
  }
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
