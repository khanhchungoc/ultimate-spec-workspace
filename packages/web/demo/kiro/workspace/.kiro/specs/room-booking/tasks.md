# Implementation Plan

- [x] 1. Set up the project and database
  - Add migrations for rooms and bookings
  - _Requirements: 1.1, 2.2_

- [x] 2. Implement room search
- [x] 2.1 Add the search endpoint
  - _Requirements: 1.1, 1.2_
- [x] 2.2 Add the search page
  - _Requirements: 1.1_

- [x] 3. Implement booking
- [x] 3.1 Add the booking endpoint with overlap protection
  - _Requirements: 2.1, 2.2_

- [ ] 4. Implement check-in
- [x] 4.1 Save the arrival time
  - _Requirements: 3.1_
- [ ] 4.2 Add the Check in button
  - _Requirements: 3.1_

- [ ] 5. Add the release job
  - Depends on task 4
  - _Requirements: 4.1_
