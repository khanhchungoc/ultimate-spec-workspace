# Bugfix Requirements Document

## Introduction

In offices outside UTC, the check-in window opens at the wrong time.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN the office is not in UTC THEN the system opens check-in some hours early or late

### Expected Behavior (Correct)

2.1 WHEN the office is not in UTC THEN the system SHALL open check-in 10 minutes before the local start time

### Unchanged Behavior (Regression Prevention)

3.1 WHEN the office is in UTC THEN the system SHALL CONTINUE TO open check-in 10 minutes before the start time
