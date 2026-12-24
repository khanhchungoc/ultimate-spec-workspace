# Contract: Bookings

`POST /bookings`

```json
{ "roomId": "r-12", "start": "2026-12-28T09:00:00Z", "end": "2026-12-28T10:00:00Z" }
```

| Result | Meaning |
|---|---|
| 201 | Booked |
| 409 | The time overlaps another booking |
