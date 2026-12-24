# Roadmap: RoomFlow

## Overview

Search first, then booking, check-in and visitors.

## Phases

- [x] **Phase 1: Room search** - Find free rooms
- [x] **Phase 2: Room booking** - Book without overlaps
- [ ] **Phase 3: Check-in** - Confirm arrival and release empty rooms
- [ ] **Phase 4: Visitor check-in** - Register and welcome visitors

## Phase Details

### Phase 1: Room search
**Goal**: Employees find a free room
**Depends on**: Nothing (first phase)

Plans:
- [x] 01-01: Search query
- [x] 01-02: Search page

### Phase 2: Room booking
**Goal**: A room cannot be booked twice
**Depends on**: Phase 1

Plans:
- [x] 02-01: Overlap rule and endpoint
- [x] 02-02: Confirm dialog

### Phase 3: Check-in
**Goal**: Empty booked rooms become free
**Depends on**: Phase 2

Plans:
- [x] 03-01: Save the arrival time
- [ ] 03-02: Release no-show rooms

### Phase 4: Visitor check-in
**Goal**: Reception expects each visitor
**Depends on**: Phase 2

Plans:
- [ ] 04-01: Register a visitor
- [ ] 04-02: Kiosk and host message

## Progress

| Phase | Plans Complete | Status |
|---|---|---|
| 1. Room search | 2/2 | Complete |
| 2. Room booking | 2/2 | Complete |
| 3. Check-in | 1/2 | In progress |
| 4. Visitor check-in | 0/2 | Not started |
