# Design Document

## Overview

The release job sends one reminder to the owner before it frees a room. This spec started from the design.

## Architecture

```mermaid
flowchart LR
  Job[Release job] --> Due{Start + 5 minutes}
  Due -->|No check-in| Queue{{Queue}} --> Email
```

## Components and Interfaces

```ts
interface ReminderService {
  dueAt(now: Date): Promise<Booking[]>;
  send(booking: Booking): Promise<void>;
}
```

## Data Models

The booking gets one new field, `remindedAt`.

## Correctness Properties

### Property 1: One reminder for each booking

*For any* number of job runs, the owner gets at most one reminder.

**Validates: Requirements 1.2**

## Error Handling

If the queue is not available, the next run tries again.

## Testing Strategy

A unit test runs the job two times.
