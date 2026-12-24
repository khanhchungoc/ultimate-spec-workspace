---
description: "Task list for Room Booking"
---

# Tasks: Room Booking

**Input**: Design documents from `specs/001-room-booking/`

**Prerequisites**: plan.md (required), spec.md (required for user stories)

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup (Shared Infrastructure)

- [x] T001 Create the project structure in backend/ and frontend/

---

## Phase 2: Foundational (Blocking Prerequisites)

- [x] T002 Add the database migrations in backend/src/db/

**Checkpoint**: Foundation ready

---

## Phase 3: User Story 1 - Search available rooms (Priority: P1) 🎯 MVP

**Goal**: List free rooms.

**Independent Test**: Search a time slot.

### Implementation for User Story 1

- [x] T003 [P] [US1] Add the search endpoint in backend/src/booking/search.ts
- [x] T004 [US1] Add the search page in frontend/src/pages/Search.tsx

---

## Phase 4: User Story 2 - Book a room (Priority: P1)

**Goal**: Save a booking.

**Independent Test**: Book a free room.

### Implementation for User Story 2

- [x] T005 [US2] Add the overlap constraint in backend/src/db/booking.sql
- [x] T006 [US2] Add the booking endpoint in backend/src/booking/book.ts
- [x] T007 [P] [US2] Add the confirm dialog in frontend/src/pages/Confirm.tsx

---

## Phase 5: User Story 3 - Check in to a booking (Priority: P2)

**Goal**: Save the arrival.

**Independent Test**: Check in to a booking.

### Implementation for User Story 3

- [x] T008 [US3] Add the check-in endpoint in backend/src/booking/checkIn.ts
- [ ] T009 [US3] Add the Check in button in frontend/src/pages/MyBookings.tsx

---

## Phase 6: User Story 4 - Release no-show rooms (Priority: P2)

**Goal**: Free unused rooms.

**Independent Test**: Do not check in and wait.

### Implementation for User Story 4

- [ ] T010 [US4] Add the release job in backend/src/booking/release.ts
- [ ] T011 [US4] Email the owner in backend/src/booking/releaseEmail.ts

---

## Phase 7: Polish & Cross-Cutting Concerns

- [ ] T012 [P] Run the steps of specs/001-room-booking/quickstart.md

---

## Dependencies & Execution Order

- Setup comes before Foundational
- Foundational blocks all user stories
- Polish comes last

## Implementation Strategy

Deliver user story 1 first. Then add one story at a time.
