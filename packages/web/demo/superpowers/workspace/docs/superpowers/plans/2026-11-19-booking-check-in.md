# Booking Check-in Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save the arrival time.

**Tech Stack:** TypeScript, PostgreSQL

---

### Task 1: Endpoint

- [x] **Step 1: Write the failing test**
- [x] **Step 2: Add the endpoint**

### Task 2: Button

- [ ] **Step 1: Add the button on My bookings**
- [ ] **Step 2: Check the time window**

```ts
const open = now >= start - 10 * MINUTE && now <= start + 10 * MINUTE;
```
