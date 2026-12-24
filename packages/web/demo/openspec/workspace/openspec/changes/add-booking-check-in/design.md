# Design

## Context

A booking has a start and an end. It has no arrival time yet.

## Goals / Non-Goals

**Goals:**
Save the arrival time.

**Non-Goals:**
Sensors in the room.

## Decisions

```mermaid
stateDiagram-v2
  [*] --> Booked
  Booked --> CheckedIn: check in
  Booked --> Released: 10 minutes without check-in
  CheckedIn --> [*]
  Released --> [*]
```

| Option | Choice |
|---|---|
| Check in with a QR code | Later |
| Check in with a button | Now |

## Risks / Trade-offs

[A person checks in and does not come] → We accept this.
