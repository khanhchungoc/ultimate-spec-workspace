# Requirements Document

## Introduction

Hosts register visitors. Visitors check in at a kiosk.

## Glossary

- **System**: the RoomFlow booking service.

## Requirements

### Requirement 1: Register a visitor

**User Story:** As a host, I want to register a visitor, so that reception expects them.

#### Acceptance Criteria

1. WHEN a host saves a visit THEN the system SHALL list it for that day.

### Requirement 2: Notify the host

**User Story:** As a host, I want a message on arrival, so that I can meet my visitor.

#### Acceptance Criteria

1. WHEN a visitor checks in THEN the system SHALL message the host.
