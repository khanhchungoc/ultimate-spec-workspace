---
stepsCompleted: [requirements, epics, stories]
inputDocuments: [prd.md, architecture.md]
---

# RoomFlow - Epic Breakdown

## Overview

Two epics. The first one is in development.

### FR Coverage Map

| Requirement | Epic |
|---|---|
| FR1, FR2, FR3, FR4 | Epic 1 |
| FR5 | Epic 2 |

## Epic 1: Booking and Check-in

Employees find a room, book it and confirm arrival.

### Story 1.1: Search available rooms

As an employee,
I want to search rooms by time, floor and size,
So that I find a free room fast.

**Acceptance Criteria:**

**Given** a time slot and a party size
**When** I search
**Then** I see only free rooms that are large enough

### Story 1.2: Book a room

As an employee,
I want to book a free room,
So that nobody else takes it.

**Acceptance Criteria:**

**Given** a free room
**When** I confirm the booking
**Then** the room shows as booked
**And** a second booking for the same time fails

### Story 1.3: Check in to a booking

As an employee,
I want to check in when I arrive,
So that my room is not released.

**Acceptance Criteria:**

**Given** a booking that starts now
**When** I select Check in
**Then** the booking shows as checked in

### Story 1.4: Release no-show rooms

As an office admin,
I want empty booked rooms to become free,
So that other people can use them.

**Acceptance Criteria:**

**Given** a booking without a check-in
**When** 10 minutes pass after the start time
**Then** the room is free again

### Story 1.5: Cancel or change a booking

As an employee,
I want to cancel or move a booking,
So that my plan can change.

**Acceptance Criteria:**

**Given** a booking that has not started
**When** I cancel it
**Then** the room is free again

## Epic 2: Visitor Check-in

Hosts register visitors, and visitors check in at a kiosk.

### Story 2.1: Register a visitor

As a host,
I want to register a visitor before the visit,
So that reception expects them.

**Acceptance Criteria:**

**Given** a visitor name and a visit time
**When** I save the visit
**Then** the visit appears in the day list

### Story 2.2: Notify the host on arrival

As a host,
I want a message when my visitor arrives,
So that I can meet them.

**Acceptance Criteria:**

**Given** a registered visitor
**When** the visitor checks in at the kiosk
**Then** I receive a message
