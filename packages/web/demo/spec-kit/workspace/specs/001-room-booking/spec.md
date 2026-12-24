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

**Why this priority**: It shows which rooms are in use.

**Independent Test**: Check in to a booking that starts now.

**Acceptance Scenarios**:

1. **Given** a booking that starts now, **When** I check in, **Then** the booking is checked in.

---

### User Story 4 - Release no-show rooms (Priority: P2)

An empty booked room becomes free after 10 minutes. It needs user story 3.

**Why this priority**: It gives unused rooms back.

**Independent Test**: Book a room and do not check in.

**Acceptance Scenarios**:

1. **Given** no check-in, **When** 10 minutes pass, **Then** the room is free.

---

### Edge Cases

- What happens when two employees confirm the same slot at once?
- How does the system handle a booking in the past?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST reject overlapping bookings.
- **FR-002**: System MUST release a room 10 minutes after the start without a check-in.

### Key Entities *(include if feature involves data)*

- **Room**: a place with a name, a floor and a number of seats
- **Booking**: one room, one owner and one time slot

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A booking takes less than 1 minute.
- **SC-002**: No room has two bookings for one time.

## Assumptions

- Employees sign in with their work account.
- Recurring bookings are out of scope.
