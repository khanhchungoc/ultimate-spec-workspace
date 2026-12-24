# Story 1.2: Book a room

Status: done

## Story

As an employee,
I want to book a free room,
so that nobody else takes it.

## Acceptance Criteria

1. A confirmed booking shows as booked.
2. A second booking for the same slot fails.

## Tasks / Subtasks

- [x] Task 1: Add the booking table and constraint (AC: 2)
- [x] Task 2: Add the booking endpoint (AC: 1)
- [x] Task 3: Add the confirm screen (AC: 1)

## Dev Notes

- Depends on story 1.1 for the room list.
- The database rejects overlaps. See the architecture document.
