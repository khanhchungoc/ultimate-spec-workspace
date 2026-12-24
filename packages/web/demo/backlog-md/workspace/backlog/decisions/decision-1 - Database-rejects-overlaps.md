---
id: decision-1
title: Database rejects overlaps
date: '2026-10-06'
status: accepted
---

## Context

Two requests can arrive at the same time.

## Decision

Use a database constraint.

## Consequences

The service shows the next free time when the database rejects a booking.
