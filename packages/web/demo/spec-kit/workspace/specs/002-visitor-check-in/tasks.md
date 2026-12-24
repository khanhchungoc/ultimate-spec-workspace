---
description: "Task list for Visitor Check-in"
---

# Tasks: Visitor Check-in

**Input**: Design documents from `specs/002-visitor-check-in/`

**Prerequisites**: plan.md (required), spec.md (required for user stories)

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup (Shared Infrastructure)

- [x] T001 Create the visit module in backend/src/visits/

---

## Phase 2: Foundational (Blocking Prerequisites)

- [x] T002 Add the visit migration in backend/src/db/visits.sql

**Checkpoint**: Foundation ready

---

## Phase 3: User Story 1 - Register a visitor (Priority: P1) 🎯 MVP

**Goal**: Keep a day list.

**Independent Test**: Save a visit.

### Implementation for User Story 1

- [x] T003 [US1] Add the visit endpoint in backend/src/visits/register.ts
- [ ] T004 [US1] Add the registration form in frontend/src/pages/Register.tsx

---

## Phase 4: User Story 2 - Send a visitor pass (Priority: P2)

**Goal**: Email a pass.

**Independent Test**: Send a pass to a test address.

### Implementation for User Story 2

- [ ] T005 [US2] Build the pass email in backend/src/visits/pass.ts
- [ ] T006 [US2] Add a Send button in frontend/src/pages/DayList.tsx

---

## Phase 5: User Story 3 - Notify the host on arrival (Priority: P3)

**Goal**: Tell the host.

**Independent Test**: Check in as a visitor.

### Implementation for User Story 3

- [ ] T007 [US3] Add the kiosk check-in in frontend/src/pages/Kiosk.tsx
- [ ] T008 [US3] Send the host message in backend/src/visits/notify.ts

---

## Phase 6: Polish & Cross-Cutting Concerns

- [ ] T009 [P] Add notes about visits in docs/visits.md

---

## Dependencies & Execution Order

- Setup comes before Foundational
- Foundational blocks all user stories
- Polish comes last

## Implementation Strategy

Deliver user story 1 first. Then add one story at a time.
