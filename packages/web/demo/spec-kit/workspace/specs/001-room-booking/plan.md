# Implementation Plan: Room Booking

**Branch**: `001-room-booking` | **Date**: 2026-10-03 | **Spec**: [spec.md](./spec.md)

## Summary

A web app and one API. The database rejects overlaps.

## Technical Context

**Language/Version**: TypeScript 5

**Primary Dependencies**: Express, React

**Storage**: PostgreSQL

**Testing**: Unit tests and API tests

**Target Platform**: Linux server and modern browsers

**Project Type**: web-service

**Performance Goals**: Pages answer in less than 1 second

**Constraints**: Times are stored in UTC

**Scale/Scope**: 500 employees

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Simple first: pass. Test the rules: pass. Times in UTC: pass.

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

### Documentation (this feature)

```text
specs/001-room-booking/
plan.md
research.md
data-model.md
quickstart.md
contracts/
tasks.md
```

### Source Code (repository root)

```text
backend/src/booking/
frontend/src/pages/
backend/tests/
```

**Structure Decision**: A web application with one API.

## Complexity Tracking

There are no violations.

See [research](research.md), [data model](data-model.md) and [contract](contracts/bookings.md).
