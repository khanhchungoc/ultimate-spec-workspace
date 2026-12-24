# Spec Delta

## Purpose

Let employees find a free meeting room and book it without conflicts.

## ADDED Requirements

### Requirement: Search free rooms

The system SHALL list only rooms that are free and large enough.

#### Scenario: Party size

- **WHEN** an employee searches for 8 people
- **THEN** rooms with less than 8 seats do not show
