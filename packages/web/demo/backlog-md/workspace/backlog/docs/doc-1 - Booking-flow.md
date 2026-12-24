---
id: doc-1
title: Booking flow
type: guide
---

```mermaid
flowchart TD
  Search --> Pick[Pick a room] --> Confirm
  Confirm -->|Overlap| Search
  Confirm -->|Saved| CheckIn[Check in]
  CheckIn -->|No show| Release
```

| Step | Time limit |
|---|---|
| Check in | 10 minutes after the start |
