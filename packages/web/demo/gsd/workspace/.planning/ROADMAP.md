# Roadmap: RoomFlow

## Milestones

- ✅ **v1.0 Search** - Phase 1 (shipped 2026-10-14)
- 🚧 **v1.1 Booking and visitors** - Phases 2-4 (in progress)

## Phases

<details>
<summary>✅ v1.0 Search (Phase 1) - SHIPPED 2026-10-14</summary>

### Phase 1: Room search
**Goal**: Employees find a free room
**Plans**: 2 plans

Plans:
- [x] 01-01: Search query
- [x] 01-02: Search page

</details>

### 🚧 v1.1 Booking and visitors (In Progress)

- [x] **Phase 2: Room booking** - Book without overlaps
- [ ] **Phase 3: Check-in** - Confirm arrival and release empty rooms
- [ ] **Phase 4: Visitor check-in** - Register and welcome visitors

#### Phase 2: Room booking
**Goal**: A room cannot be booked twice
**Depends on**: Phase 1
**Requirements**: BOOK-02

Plans:
- [x] 02-01: Overlap rule and endpoint
- [x] 02-02: Confirm dialog

#### Phase 3: Check-in
**Goal**: Empty booked rooms become free
**Depends on**: Phase 2
**Requirements**: BOOK-03

Plans:
- [x] 03-01: Save the arrival time
- [ ] 03-02: Release no-show rooms

#### Phase 4: Visitor check-in
**Goal**: Reception expects each visitor
**Depends on**: Phase 2
**Requirements**: VIS-01

Plans:
- [ ] 04-01: Register a visitor
- [ ] 04-02: Kiosk and host message

## Progress

| Phase | Milestone | Plans Complete | Status | Completed |
|---|---|---|---|---|
| 1. Room search | v1.0 | 2/2 | Complete | 2026-10-14 |
| 2. Room booking | v1.1 | 2/2 | Complete | 2026-11-24 |
| 3. Check-in | v1.1 | 1/2 | In progress | - |
| 4. Visitor check-in | v1.1 | 0/2 | Not started | - |
