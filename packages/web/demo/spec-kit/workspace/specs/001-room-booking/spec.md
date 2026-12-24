# Feature Specification: Room Booking

**Feature Branch**: `001-room-booking`

**Created**: 2026-10-02

**Status**: Draft

**Input**: User description: "Employees search, book and check in to meeting rooms"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Search available rooms (Priority: P1)

An employee searches free rooms by time, floor and size.

**Why this priority**: Nothing else works without it.

**Independent Test**: Search a time slot and compare the list with the bookings.

**Acceptance Scenarios**:

1. **Given** a booked room, **When** I search that time, **Then** the room does not show.

---

### User Story 2 - Book a room (Priority: P1)

An employee books a free room.

**Why this priority**: It is the main goal.

**Independent Test**: Book a room and search again.

**Acceptance Scenarios**:

1. **Given** a free room, **When** I confirm, **Then** the room is booked.

---

### User Story 3 - Check in to a booking (Priority: P2)

The owner confirms arrival.

**Acceptance Scenarios**:

1. **Given** a booking that starts now, **When** I check in, **Then** the booking is checked in.

---

### User Story 4 - Release no-show rooms (Priority: P2)

An empty booked room becomes free after 10 minutes. It needs user story 3.

**Acceptance Scenarios**:

1. **Given** no check-in, **When** 10 minutes pass, **Then** the room is free.

## Requirements *(mandatory)*

- **FR-001**: System MUST reject overlapping bookings.
- **FR-002**: System MUST release a room 10 minutes after the start without a check-in.

## Success Criteria

- **SC-001**: A booking takes less than 1 minute.
