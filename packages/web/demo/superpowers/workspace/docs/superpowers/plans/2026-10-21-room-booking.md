# Room Booking Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save bookings without overlaps.

**Architecture:** An exclusion constraint holds the overlap rule.

**Tech Stack:** TypeScript, PostgreSQL

**Spec:** `docs/superpowers/specs/2026-10-20-room-booking-design.md`

## Global Constraints

- The database rejects overlaps.

## Review Focus

- Two requests for one slot at the same moment give one booking.

---

### Task 1: Overlap rule

**Files:**
- Create: `src/booking/book.ts`
- Test: `tests/booking/book.test.ts`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- book`
Expected: FAIL

- [ ] **Step 3: Add the constraint and implement `book(roomId: string, from: Date, to: Date): Promise<Booking>`**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- book`
Expected: PASS

- [ ] **Step 5: Commit**

### Task 2: Confirm dialog

**Files:**
- Create: `src/pages/ConfirmDialog.tsx`
- Test: `tests/pages/ConfirmDialog.test.tsx`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- ConfirmDialog`
Expected: FAIL

- [ ] **Step 3: Implement `ConfirmDialog` with a Confirm and a Cancel button**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- ConfirmDialog`
Expected: PASS

- [ ] **Step 5: Commit**
