# Design

## Context

Visits have no system today.

## Goals / Non-Goals

**Goals:**
Keep a record of each visit.

**Non-Goals:**
Badge printing.

## Decisions

Keep the visit apart from the room booking. A visit can happen without a room.

```json
{ "visitor": "Guest 1", "host": "host@example.com", "start": "2026-12-28T09:00:00Z" }
```

## Risks / Trade-offs

[A host forgets to register] → Reception adds the visit.
