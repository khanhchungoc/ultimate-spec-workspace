---
stepsCompleted: [context, decisions, structure]
---

# Architecture Decision Document

## Context

RoomFlow has a web app, one API and one database.

```mermaid
flowchart LR
  Web[Web app] --> API[Booking API]
  API --> DB[(Database)]
  API --> Bus{{Message queue}}
  Bus --> Mail[Email sender]
```

## Core Architectural Decisions

| Decision | Choice | Reason |
|---|---|---|
| Overlap protection | Database exclusion constraint | Two requests cannot win the same slot |
| No-show release | Scheduled job each minute | Simple and easy to test |
| Messages | Queue between API and email | A slow mail server does not block booking |

## Data Rules

```sql
ALTER TABLE booking ADD CONSTRAINT no_overlap
  EXCLUDE USING gist (room_id WITH =, during WITH &&);
```
