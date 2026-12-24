# Room Search Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Return free rooms.

**Architecture:** One query reads rooms and bookings. The page calls one endpoint.

**Tech Stack:** TypeScript, PostgreSQL

**Spec:** `docs/superpowers/specs/2026-10-05-room-search-design.md`

## Global Constraints

- All times are in UTC.

## Review Focus

- A booking that ends at the start time leaves the room free.

---

### Task 1: Search query

**Files:**
- Create: `src/search/findRooms.ts`
- Test: `tests/search/findRooms.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test('hides a booked room', async () => {
  expect(await findRooms(nine, ten, 4)).not.toContain(booked);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test -- findRooms`
Expected: FAIL

- [ ] **Step 3: Implement `findRooms(from: Date, to: Date, seats: number): Promise<Room[]>` in `src/search/findRooms.ts`**
- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test -- findRooms`
Expected: PASS

- [ ] **Step 5: Commit**
