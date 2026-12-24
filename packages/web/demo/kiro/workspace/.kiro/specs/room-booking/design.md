# Design Document

## Overview

One API with a booking table. The database rejects overlaps.

## Architecture

```mermaid
flowchart LR
  Web --> API
  API --> DB[(PostgreSQL)]
  Job[Release job] --> DB
  API --> Queue{{Queue}} --> Email
```

## Components and Interfaces

```ts
interface BookingService {
  search(from: Date, to: Date, seats: number): Promise<Room[]>;
  book(roomId: string, from: Date, to: Date): Promise<Booking>;
}
```

## Error Handling

| Case | Response |
|---|---|
| Overlap | 409 with the next free time |
| Unknown room | 404 |

## Data Models

| Entity | Fields |
|---|---|
| Room | id, name, floor, seats |
| Booking | id, roomId, ownerEmail, from, to, checkedInAt |

## Correctness Properties

### Property 1: Search returns only free rooms

*For any* time slot, no returned room has a booking in that slot.

**Validates: Requirements 1.1**

### Property 2: No two bookings overlap

*For any* two saved bookings of one room, their times do not overlap.

**Validates: Requirements 2.2**

## Testing Strategy

Unit tests cover the booking rules. Property tests cover the two properties.
