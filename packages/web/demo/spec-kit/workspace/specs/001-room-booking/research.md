# Research: Room Booking

## Overlap protection

**Decision**: Use a database exclusion constraint.

**Rationale**: It works even when two requests arrive together.

**Alternatives considered**: A check in application code. It has a race.
