# Feature Specification: Visitor Check-in

**Feature Branch**: `002-visitor-check-in`

**Status**: Draft

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Register a visitor (Priority: P1)

A host registers a visitor before the visit.

**Acceptance Scenarios**:

1. **Given** a visit time, **When** I save, **Then** the visit shows in the day list.

---

### User Story 2 - Send a visitor pass (Priority: P2)

The visitor receives a pass by email.

**Acceptance Scenarios**:

1. **Given** a saved visit, **When** I send the pass, **Then** the visitor gets an email.

---

### User Story 3 - Notify the host on arrival (Priority: P3)

The host gets a message when the visitor checks in.

**Acceptance Scenarios**:

1. **Given** a registered visitor, **When** they check in, **Then** the host gets a message.
