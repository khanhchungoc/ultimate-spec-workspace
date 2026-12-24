# Spec Delta

## ADDED Requirements

### Requirement: No double booking

The system SHALL reject a booking that overlaps another booking.

#### Scenario: Same slot

- **WHEN** two employees book the same room for the same time
- **THEN** only the first booking succeeds
