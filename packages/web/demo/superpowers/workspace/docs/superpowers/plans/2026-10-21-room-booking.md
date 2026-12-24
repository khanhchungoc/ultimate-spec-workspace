# Room Booking Implementation Plan

> **For agentic workers:** Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Save bookings without overlaps.

**Tech Stack:** TypeScript, PostgreSQL

---

### Task 1: Overlap rule

- [x] **Step 1: Write the failing test**
- [x] **Step 2: Add the constraint**

```sql
ALTER TABLE booking ADD CONSTRAINT no_overlap EXCLUDE USING gist (room_id WITH =, during WITH &&);
```

### Task 2: Confirm dialog

- [x] **Step 1: Build the dialog**
