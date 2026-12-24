# Room Booking Design

**Date:** 2026-10-20

## Intent

A found room is of no use when a second person takes it.

## Goals

- Book a free room without conflicts.

## Non-goals

- Repeat bookings.

## Constraints

- The database rejects overlaps.

## Approach

One endpoint inserts the booking. An overlap returns 409 with the next free time.

```mermaid
sequenceDiagram
  participant U as Employee
  participant A as API
  participant D as Database
  U->>A: Book
  A->>D: Insert
  D-->>A: Accepted or overlap
  A-->>U: Result
```

## Left to the builder

- The text of the confirm dialog.
