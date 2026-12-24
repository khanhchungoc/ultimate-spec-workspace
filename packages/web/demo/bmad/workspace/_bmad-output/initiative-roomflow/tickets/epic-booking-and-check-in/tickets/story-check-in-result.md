---
title: 'Check in to a booking'
ticket: '3'
status: in-progress
---

# Check in to a booking

## Implementation Notes

The endpoint works. The button on My bookings is not ready.

```ts
const canCheckIn = now >= start - 10 * MINUTE && now <= start + 10 * MINUTE;
```
