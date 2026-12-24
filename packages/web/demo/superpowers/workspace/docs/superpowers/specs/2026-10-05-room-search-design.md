# Room Search Design

**Date:** 2026-10-05

## Intent

Employees walk from floor to floor to find a free room.

## Goals

- Find a free room by time, floor and size.

## Non-goals

- Booking the room.

## Constraints

- All times are in UTC.

## Approach

A single query returns free rooms. Booking uses the same overlap rule.

| Filter | Required |
|---|---|
| Time | Yes |
| Seats | Yes |
| Floor | No |

## Left to the builder

- The order of the results.
