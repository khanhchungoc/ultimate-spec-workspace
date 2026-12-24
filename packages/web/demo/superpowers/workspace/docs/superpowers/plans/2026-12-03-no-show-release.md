# No-show Release Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Free rooms without a check-in.

**Architecture:** A scheduled job marks old bookings as released.

**Tech Stack:** TypeScript, PostgreSQL

**Spec:** `docs/superpowers/specs/2026-12-02-no-show-release-design.md`

## Global Constraints

- The job runs each minute.

## Review Focus

- A second run does not send a second email.

---

### Task 1: Release job

**Files:**
- Create: `src/jobs/release.ts`
- Test: `tests/jobs/release.test.ts`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- release`
Expected: FAIL

- [ ] **Step 3: Implement `releaseNoShows(now: Date): Promise<number>` and schedule it**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- release`
Expected: PASS

- [ ] **Step 5: Commit**

### Task 2: Owner email

**Files:**
- Create: `src/jobs/releaseEmail.ts`
- Test: `tests/jobs/releaseEmail.test.ts`

- [ ] **Step 1: Write the failing test**
- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- releaseEmail`
Expected: FAIL

- [ ] **Step 3: Implement `sendReleaseEmail(booking: Booking): Promise<void>`**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- releaseEmail`
Expected: PASS

- [ ] **Step 5: Commit**
