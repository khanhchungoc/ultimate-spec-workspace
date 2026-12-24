# Feature Specification: Room Approvals

**Feature Branch**: `003-room-approvals`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "Large rooms need an approval"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Request approval for a large room (Priority: P2)

A booking of a room with more than 20 seats needs an approval.

**Why this priority**: Large rooms are few.

**Independent Test**: Book a large room.

**Acceptance Scenarios**:

1. **Given** a large room, **When** I book it, **Then** the booking waits for approval.

---

### User Story 2 - Approve or reject a request (Priority: P2)

An office admin decides.

**Why this priority**: A request needs an answer.

**Independent Test**: Approve a waiting request.

**Acceptance Scenarios**:

1. **Given** a waiting request, **When** I approve it, **Then** the booking is confirmed.

---

### Edge Cases

- What happens when nobody answers before the start time?

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: System MUST hold a booking of a large room until an approval.
- **FR-002**: System MUST send the request to [NEEDS CLARIFICATION: Who approves when the admin is away?]

### Key Entities *(include if feature involves data)*

- **Approval**: the decision of an admin on one booking

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A request gets an answer within 1 working day.

## Assumptions

- A large room has more than 20 seats.
