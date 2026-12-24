# Requirements Document

## Introduction

Owners get a reminder before RoomFlow frees their room. These requirements come from the design.

## Glossary

- **System**: the RoomFlow booking service.
- **Reminder**: one email to the owner of a booking.

## Requirements

### Requirement 1: Remind the owner

**User Story:** As an employee, I want a reminder to check in, so that I keep my room.

#### Acceptance Criteria

1. IF nobody checks in within 5 minutes THEN the System SHALL send a reminder to the owner.
2. THE System SHALL send at most one reminder for each booking.

### Requirement 2: Turn reminders off

**User Story:** As an employee, I want to turn reminders off, so that I get less email.

#### Acceptance Criteria

1. WHERE reminders are off THE System SHALL send no reminder.
