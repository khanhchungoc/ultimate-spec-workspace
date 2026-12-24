# Implementation Plan: Room Booking

## Overview

The plan builds the data model first, then search, booking, check-in and release. All code is TypeScript.

## Tasks

- [x] 1. Set up the project and database
  - Add migrations for rooms and bookings
  - _Requirements: 1.1, 2.2_

- [x] 2. Implement room search
  - [x] 2.1 Add the search endpoint
    - Filter by time slot and party size
    - _Requirements: 1.1, 1.2_
  - [x] 2.2 Add the search page
    - _Requirements: 1.1_
  - [ ]* 2.3 Write property test for free rooms
    - **Property 1: Search returns only free rooms**
    - **Validates: Requirements 1.1**

- [x] 3. Implement booking
  - [x] 3.1 Add the booking endpoint with overlap protection
    - _Requirements: 2.1, 2.2_
  - [ ]* 3.2 Write property test for overlaps
    - **Property 2: No two bookings overlap**
    - **Validates: Requirements 2.2**

- [ ] 4. Implement check-in
  - [x] 4.1 Save the arrival time
    - _Requirements: 3.1_
  - [ ] 4.2 Add the Check in button
    - _Requirements: 3.1_

- [ ] 5. Add the release job
  - Depends on task 4
  - _Requirements: 4.1_

- [ ] 6. Checkpoint - Ensure all tests pass
  - Ask the user if questions arise.

## Notes

- Tasks marked with `*` are optional and can be skipped for a faster first release
- Each task names its requirements
