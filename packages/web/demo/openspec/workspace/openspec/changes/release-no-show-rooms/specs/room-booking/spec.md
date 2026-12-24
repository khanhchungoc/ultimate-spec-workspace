# Spec Delta

## ADDED Requirements

### Requirement: Release no-show rooms

The system SHALL free a room 10 minutes after the start when nobody checked in.

#### Scenario: No arrival

- **WHEN** 10 minutes pass without a check-in
- **THEN** other people can book the room
