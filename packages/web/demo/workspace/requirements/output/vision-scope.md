---
type: Vision & Scope
status: signed-off
description: "RoomFlow lets employees book meeting rooms, register visitors and manage rooms in one company with several offices."
tags: [requirement, vision, scope]
timestamp: "2026-11-02T09:00:00Z"
source_refs: []
---

# Vision & Scope — RoomFlow

This is invented sample content for a public demo.

---

## 1. Delivery Scope

**Scope Statement**: Build a web and mobile app for room booking, visitor check-in, approvals and room administration.

### In-Scope Delivery Work
| Track / Capability | Team Action | What the Team Delivers | Phase / Wave | Status |
|---|---|---|---|---|
| [Room Booking](epic-01-room-booking/epic-01-room-booking.epic.md) | Build | Search, book, check in, release No-shows, change and repeat Bookings | MVP | Confirmed |
| [Visitor Check-in](epic-02-visitor-check-in/epic-02-visitor-check-in.epic.md) | Build | Visitor registration, Visitor pass, kiosk check-in, Host message, data deletion | Phase 2 | Confirmed |
| [Approvals and Room Administration](epic-03-approvals-and-room-admin/epic-03-approvals-and-room-admin.epic.md) | Build | Room catalogue, Approval requests, maintenance blocks, usage by Office | Phase 3 | Confirmed |

### Personas & Target Users
| Persona | Commercial Model | Primary JTBD | Key Pain Points | Status |
|---|---|---|---|---|
| Employee | Internal Ops | Find and book a free Room | Rooms stay empty but booked | Confirmed |
| Host | Internal Ops | Welcome a visitor | Late arrival notice | Confirmed |
| Receptionist | Internal Ops | Check in visitors | Paper visitor lists | Confirmed |
| Office Manager | Internal Ops | Decide requests for large Rooms | Requests by chat and email | Confirmed |
| Facilities Admin | Internal Ops | Keep Rooms ready | Broken Rooms stay bookable | Confirmed |

---

## 2. Scope Boundaries & Phases
### Out of Scope (Explicit Exclusions)
| Item | Reason for Exclusion | Status |
|---|---|---|
| Desk booking | Deferred | Confirmed |
| Catering orders | Deferred | Confirmed |
| Door access control | Another system owns it | Confirmed |

### Phase Boundaries
| Phase | Scope | Target |
|---|---|---|
| Phase 1 / MVP | Room Booking | March 2027 |
| Phase 2 | Visitor Check-in | May 2027 |
| Phase 3 | Approvals and Room Administration | July 2027 |

```mermaid
gantt
  title RoomFlow phases
  dateFormat YYYY-MM-DD
  axisFormat %b %Y
  section Phase 1
  Room Booking :p1, 2027-01-04, 2027-03-26
  section Phase 2
  Visitor Check-in :p2, after p1, 56d
  section Phase 3
  Approvals and Administration :p3, after p2, 63d
  Full launch :milestone, after p3, 0d
```

---

## 3. Key Constraints & Non-Functional Requirements (Global)

| Category | Constraint / Requirement | Status |
|---|---|---|
| Security | Company single sign-on and role-based access | Confirmed |
| Compliance / Regulatory | Delete personal visitor data after 30 days | Confirmed |
| Performance / SLA | Common actions finish in 3 seconds or less | Confirmed |
| Accessibility | WCAG 2.2 AA | Confirmed |
| Platforms / Devices | Current desktop browsers, phones and a reception tablet | Confirmed |
| Integrations | Company directory and email service | Candidate |

Global rules:

| Rule | Statement |
|---|---|
| BR-01 | A Booking lasts 15 minutes to 4 hours. |
| BR-02 | An Employee has at most 5 future Bookings. |
| BR-03 | A Booking without Check-in is released 10 minutes after its start and becomes a No-show. |
| BR-04 | Rooms with more than 20 seats need an Approval request. |
| BR-05 | A Visitor pass is valid for one day and one Office. |
| BR-06 | Personal visitor data is deleted after 30 days. |

---

## 4. Key Assumptions & Risks

| Type | Item | Impact | Owner / Status |
|---|---|---|---|
| Assumption | Every Employee has a company sign-in | High | Product team, Validated |
| Risk | Employees forget to check in | Medium | Office Manager, Open |
| Dependency | Facilities team confirms maintenance types | Medium | Facilities Admin, Open |

---

## 5. Open Questions

| ID | Question | Needed From | Status |
|---|---|---|---|
| Q001 | Who decides requests when an Office Manager is away? | Product team | Open |
| Q002 | Do working hours differ by Office? | Facilities Admin | Deferred |

---

## Referenced Documents

No project documents were referenced. All content is invented for this demo.
