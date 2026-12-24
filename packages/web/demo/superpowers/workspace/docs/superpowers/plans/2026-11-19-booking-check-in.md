# Booking Check-in Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save the arrival time.

**Architecture:** One endpoint writes the time. My bookings shows the button inside the window.

**Tech Stack:** TypeScript, PostgreSQL

**Spec:** `docs/superpowers/specs/2026-11-18-booking-check-in-design.md`

## Global Constraints

- Check-in opens 10 minutes before the start.
- Check-in closes 10 minutes after the start.

## Review Focus

- A check-in exactly 10 minutes after the start is accepted.

---

### Task 1: Endpoint

**Files:**
- Create: `src/booking/checkIn.ts`
- Test: `tests/booking/checkIn.test.ts`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- checkIn`
Expected: FAIL

- [ ] **Step 3: Implement `checkIn(bookingId: string, now: Date): Promise<Booking>`**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- checkIn`
Expected: PASS

- [ ] **Step 5: Commit**

### Task 2: Button

**Files:**
- Create: `src/pages/CheckInButton.tsx`
- Test: `tests/pages/CheckInButton.test.tsx`

- [ ] **Step 1: Write the failing test**

```ts
const open = now >= start - 10 * MINUTE && now <= start + 10 * MINUTE;
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- CheckInButton`
Expected: FAIL

- [ ] **Step 3: Show the button only inside the time window**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- CheckInButton`
Expected: PASS

- [ ] **Step 5: Commit**
