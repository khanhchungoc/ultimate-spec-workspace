# Room Search Design

**Date:** 2026-10-05
**Status:** Completed

## Goal

Employees find a free room by time, floor and size.

## Approach

A single query returns free rooms. The overlap rule is shared with booking.

| Filter | Required |
|---|---|
| Time | Yes |
| Seats | Yes |
| Floor | No |
