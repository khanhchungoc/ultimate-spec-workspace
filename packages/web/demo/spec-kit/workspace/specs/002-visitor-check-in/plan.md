# Implementation Plan: Visitor Check-in

**Branch**: `002-visitor-check-in` | **Date**: 2026-11-10 | **Spec**: [spec.md](./spec.md)

## Summary

Add a visit table, a registration form and a kiosk page.

## Technical Context

**Language/Version**: TypeScript 5

**Primary Dependencies**: Express, React

**Storage**: PostgreSQL

**Testing**: Unit tests and API tests

**Target Platform**: Linux server and modern browsers

**Project Type**: web-service

**Performance Goals**: Pages answer in less than 1 second

**Constraints**: Times are stored in UTC

**Scale/Scope**: 500 employees

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

Simple first: pass. Test the rules: pass. Times in UTC: pass.

## Project Structure

### Documentation (this feature)

```text
specs/002-visitor-check-in/
plan.md
tasks.md
```

### Source Code (repository root)

```text
backend/src/visits/
frontend/src/pages/
backend/tests/
```

**Structure Decision**: A web application with one API.

## Complexity Tracking

There are no violations.
