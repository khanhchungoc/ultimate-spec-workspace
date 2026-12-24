# User Role / Persona

- Office Manager

# Primary Goal

- Decide each pending Approval request before it expires.

# Context / Use Case

- The manager gets a message about a new request and opens the inbox.

# Platform

- Web on desktop and mobile

# Screen Inventory

- Approval inbox
- Rejection dialog

# Per-Screen Layout

## Approval inbox (desktop)

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RoomFlow            Approvals (3)                  North Office  [Menu]  │
├──────────────────────────────────────────────────────────────────────────┤
│ (o) Pending   ( ) Decided   ( ) All                                      │
├──────────────────────────────┬───────────────────────────────────────────┤
│ > Harbour   Tue 14:00-15:30  │ Harbour, 24 seats                         │
│   22 people      3 h  Urgent │ Tuesday 14:00 to 15:30                    │
│ ──────────────────────────── │ Requester: [Employee name]                │
│   Summit    Wed 09:00-10:00  │ Attendees: 22                             │
│   25 people            20 h  │ Reason: Quarterly planning                │
│ ──────────────────────────── │                                           │
│   Harbour   Thu 11:00-12:00  │ Other requests for this time: none        │
│   21 people            41 h  │                                           │
│                              │              [ Reject ]   [ Approve ]     │
└──────────────────────────────┴───────────────────────────────────────────┘
```

## Approval inbox (mobile)

```text
┌──────────────────────────────┐    ┌──────────────────────────────┐
│ Approvals (3)        [Menu]  │    │ < Back                       │
│ [Pending] Decided  All       │    │ Harbour, 24 seats            │
├──────────────────────────────┤    │ Tue 14:00 to 15:30           │
│ Harbour          3 h Urgent  │    │ Attendees: 22                │
│ Tue 14:00-15:30  22 people   │    │ Reason: Quarterly planning   │
├──────────────────────────────┤    │                              │
│ Summit                 20 h  │    │ ┌──────────────────────────┐ │
│ Wed 09:00-10:00  25 people   │    │ │         Approve          │ │
├──────────────────────────────┤    │ └──────────────────────────┘ │
│ Harbour                41 h  │    │ ┌──────────────────────────┐ │
│ Thu 11:00-12:00  21 people   │    │ │         Reject           │ │
└──────────────────────────────┘    │ └──────────────────────────┘ │
                                    └──────────────────────────────┘
```

## Rejection dialog

```text
┌────────────────────────────────────────────┐
│ Reject request for Harbour                 │
│                                            │
│ Reason (the employee reads this)           │
│ ┌────────────────────────────────────────┐ │
│ │ [Reason text]                          │ │
│ └────────────────────────────────────────┘ │
│                                     0/200  │
│                                            │
│           [ Cancel ]  [ Confirm rejection ]│
└────────────────────────────────────────────┘
```

# Key Interactions & States

## Empty state

```text
┌────────────────────────────────────────────┐
│          No requests to decide.            │
│          [ Show decided requests ]         │
└────────────────────────────────────────────┘
```

## Loading state

```text
┌────────────────────────────────────────────┐
│ ░░░░░░░░░░░░░░░░░        ░░░░░             │
│ ░░░░░░░░░░░              ░░░░░             │
└────────────────────────────────────────────┘
```

## Error state

```text
┌────────────────────────────────────────────┐
│ ! This request is no longer pending.       │
│   [ Refresh list ]                         │
└────────────────────────────────────────────┘
```

# Constraints & Assumptions

- Field rules are in the [Approval inbox specification](../approval-inbox.gui.md).
- Story: [003 - Approve or reject a request](../003-approve-or-reject-a-request/003-approve-or-reject-a-request.us.md).
