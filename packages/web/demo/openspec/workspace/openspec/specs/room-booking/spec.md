# room-booking Specification

## Purpose

Let employees find a free meeting room and book it without conflicts.

## Requirements

### Requirement: Search free rooms

The system SHALL list only rooms that are free and large enough.

#### Scenario: Party size

- **WHEN** an employee searches for 8 people
- **THEN** rooms with less than 8 seats do not show

### Requirement: No double booking

The system SHALL reject a booking that overlaps another booking.

#### Scenario: Same slot

- **WHEN** two employees book the same room for the same time
- **THEN** only the first booking succeeds
