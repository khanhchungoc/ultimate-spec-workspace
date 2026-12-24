# No-show Release Design

**Date:** 2026-12-02

## Intent

An empty booked room is a wasted room.

## Goals

- Free a room when nobody checks in.

## Non-goals

- Penalties for the owner.

## Constraints

- It needs the check-in of the earlier design.

## Approach

A job runs each minute and releases bookings without a check-in.

## Left to the builder

- The text of the email.
