# Feature Specification: Visitor Check-in

**Feature Branch**: `002-visitor-check-in`

**Created**: 2026-11-09

**Status**: Draft

**Input**: User description: "Hosts register visitors and hear about their arrival"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Register a visitor (Priority: P1)

A host registers a visitor before the visit.

**Why this priority**: Reception needs the list.

**Independent Test**: Save a visit and open the day list.

**Acceptance Scenarios**:

1. **Given** a visit time, **When** I save, **Then** the visit shows in the day list.

---

### User Story 2 - Send a visitor pass (Priority: P2)

The visitor receives a pass by email.

**Why this priority**: It makes the arrival fast.

**Independent Test**: Send a pass to a test address.

**Acceptance Scenarios**:

1. **Given** a saved visit, **When** I send the pass, **Then** the visitor gets an email.

---

### User Story 3 - Notify the host on arrival (Priority: P3)

The host gets a message when the visitor checks in.

**Why this priority**: The host can also ask reception.

**Independent Test**: Check in as a visitor.

**Acceptance Scenarios**:

1. **Given** a registered visitor, **When** they check in, **Then** the host gets a message.

---

### Edge Cases

- What happens when a visitor arrives on another day?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST keep a list of visits for each day.
- **FR-002**: System MUST tell the host when a visitor checks in.

### Key Entities *(include if feature involves data)*

- **Visit**: a visitor, a host and a time

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A host registers a visitor in less than 2 minutes.

## Assumptions

- A visit can happen without a room.
