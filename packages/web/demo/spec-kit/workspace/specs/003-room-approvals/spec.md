# Feature Specification: Room Approvals

**Feature Branch**: `003-room-approvals`

**Status**: Draft

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Request approval for a large room (Priority: P2)

A booking of a room with more than 20 seats needs an approval.

**Acceptance Scenarios**:

1. **Given** a large room, **When** I book it, **Then** the booking waits for approval.

---

### User Story 2 - Approve or reject a request (Priority: P2)

An office admin decides.

**Acceptance Scenarios**:

1. **Given** a waiting request, **When** I approve it, **Then** the booking is confirmed.

## Clarifications

- [NEEDS CLARIFICATION: Who approves when the admin is away?]
