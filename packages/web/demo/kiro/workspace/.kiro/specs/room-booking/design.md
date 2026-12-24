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
