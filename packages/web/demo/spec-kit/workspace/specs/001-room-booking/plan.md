# Implementation Plan: Room Booking

**Branch**: `001-room-booking` | **Date**: 2026-10-03 | **Spec**: [spec.md](./spec.md)

## Summary

A web app and one API. The database rejects overlaps.

## Technical Context

**Language/Version**: TypeScript 5

**Storage**: PostgreSQL

**Testing**: Unit tests and API tests

## Flow

```mermaid
sequenceDiagram
  participant E as Employee
  participant A as API
  participant D as Database
  E->>A: Book room
  A->>D: Insert booking
  D-->>A: Accepted or overlap
  A-->>E: Result
```

## Project Structure

| Path | Content |
|---|---|
| `api/src/booking/` | Booking rules |
| `web/src/pages/` | Screens |

See [research](research.md), [data model](data-model.md) and [contract](contracts/bookings.md).
