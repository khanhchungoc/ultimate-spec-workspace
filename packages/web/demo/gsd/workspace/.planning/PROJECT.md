# RoomFlow

## What This Is

An app to book meeting rooms and welcome visitors.

## Core Value

A free room is found and booked in under a minute.

## System

```mermaid
flowchart LR
  Web[Web app] --> API --> DB[(Database)]
  Kiosk --> API
```

## Constraints

- Times are stored in UTC.
