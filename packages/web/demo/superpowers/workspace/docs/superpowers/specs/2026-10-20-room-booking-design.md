# Room Booking Design

**Date:** 2026-10-20
**Status:** Completed

## Goal

Employees book a free room without conflicts.

## Architecture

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

## Error handling

An overlap returns 409 with the next free time.
