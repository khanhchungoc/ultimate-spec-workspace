# Implementation Plan

- [x] 1. Write bug condition exploration test
  - **Property 1: Bug Condition** - Window follows the local start
  - The test fails on the code before the fix
  - _Requirements: 1.1, 2.1_

- [x] 2. Write preservation property tests (before the fix)
  - _Requirements: 3.1_

- [ ] 3. Fix the time zone of the check-in window
  - [x] 3.1 Send the start time with its offset
    - _Requirements: 2.1_
  - [ ] 3.2 Verify that the bug condition test now passes
    - _Requirements: 2.1_

- [ ] 4. Checkpoint - Ensure all tests pass
