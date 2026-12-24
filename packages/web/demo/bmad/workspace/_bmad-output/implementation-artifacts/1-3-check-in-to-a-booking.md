# Story 1.3: Check in to a booking

Status: in-progress

## Story

As an employee,
I want to check in when I arrive,
so that my room is not released.

## Acceptance Criteria

1. The Check in button shows 10 minutes before the start.
2. A check-in marks the booking.

## Tasks / Subtasks

- [x] Task 1: Add the check-in endpoint (AC: 2)
- [ ] Task 2: Add the button on My bookings (AC: 1)
- [ ] Task 3: Show the checked-in state to admins (AC: 2)

## Dev Notes

- Story 1.4 needs the check-in time from this story.

```ts
const canCheckIn = now >= start - 10 * MINUTE && now <= start + 10 * MINUTE;
```
