# Requirements Document

## Introduction

Employees search, book and check in to meeting rooms.

## Glossary

- **System**: the RoomFlow booking service.

## Requirements

### Requirement 1: Search available rooms

**User Story:** As an employee, I want to search rooms by time and size, so that I find a free room fast.

#### Acceptance Criteria

1. WHEN an employee searches a time slot THEN the system SHALL show only free rooms.
2. WHERE the party size is set THE system SHALL hide rooms that are too small.

### Requirement 2: Book a room

**User Story:** As an employee, I want to book a free room, so that nobody else takes it.

#### Acceptance Criteria

1. WHEN an employee confirms THEN the system SHALL save the booking.
2. IF the time overlaps another booking THEN the system SHALL reject it.

### Requirement 3: Check in

**User Story:** As an employee, I want to check in, so that my room is not released.

#### Acceptance Criteria

1. WHEN the owner checks in THEN the system SHALL save the arrival time.

### Requirement 4: Release no-show rooms

**User Story:** As an office admin, I want empty rooms released, so that other people can use them.

#### Acceptance Criteria

1. IF nobody checks in within 10 minutes THEN the system SHALL free the room.
