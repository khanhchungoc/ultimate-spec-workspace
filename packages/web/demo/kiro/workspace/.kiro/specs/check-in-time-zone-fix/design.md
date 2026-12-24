# Check-in Time Zone Bugfix Design

## Overview

The window compares a local time with a UTC time.

## Glossary

- **Bug_Condition**: the office time zone is not UTC.

## Bug Details

The page sends the start time without a time zone.

## Expected Behavior

The server compares two UTC times.

## Hypothesized Root Cause

The date is read as server time.

## Correctness Properties

### Property 1: Window follows the local start

**Validates: Requirements 2.1**

## Fix Implementation

Send the time with its offset.

## Testing Strategy

Write a test that fails before the fix. Keep the UTC tests.
