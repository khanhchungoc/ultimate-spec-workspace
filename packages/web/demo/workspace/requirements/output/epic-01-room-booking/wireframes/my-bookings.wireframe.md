---
type: Wireframe
title: "My bookings"
description: "Text wireframe of the My bookings screen for desktop and mobile."
tags: [wireframe, screen]
timestamp: "2026-11-19T11:00:00Z"
---

# My bookings wireframe

# User Role / Persona

- Employee

# Primary Goal

- Check in to the next Booking, or change and cancel Bookings.

# Context / Use Case

- The Employee opens the screen before a meeting or when plans change.

# Platform

- Web and mobile.

# Screen Inventory

- My bookings
- Cancel booking dialog

# Per-Screen Layout

## Desktop

```text
┌──────────────────────────────────────────────────────────────────────────┐
│ RoomFlow        Find a room    [My bookings]                  Employee ▾ │
├──────────────────────────────────────────────────────────────────────────┤
│ My bookings                                    3 of 5 future bookings    │
│ [Upcoming]  Past                                                         │
│                                                                          │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ Today 10:00 to 11:00   Room Cedar, floor 3           (Confirmed)     │ │
│ │ Sprint planning                        Released in 07:42             │ │
│ │                        [ Check in ]  [ Change ]  [ Cancel booking ]  │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────────────────────────────────┐ │
│ │ Thu 14:00 to 14:30     Room Birch, floor 2           (Confirmed)     │ │
│ │ Design review                                                        │ │
│ │                                      [ Change ]  [ Cancel booking ]  │ │
│ └──────────────────────────────────────────────────────────────────────┘ │
└──────────────────────────────────────────────────────────────────────────┘
```

## Mobile

```text
┌──────────────────────────────┐
│ My bookings          3 of 5  │
│ [Upcoming]  Past             │
├──────────────────────────────┤
│ Today 10:00   Room Cedar     │
│ Sprint planning (Confirmed)  │
│ Released in 07:42            │
│ ┌──────────────────────────┐ │
│ │         Check in         │ │
│ └──────────────────────────┘ │
│ Change        Cancel booking │
├──────────────────────────────┤
│ Thu 14:00     Room Birch     │
│ Design review   (Confirmed)  │
│ Change        Cancel booking │
├──────────────────────────────┤
│ Find a room   [My bookings]  │
└──────────────────────────────┘
```

## Cancel booking dialog

```text
┌────────────────────────────────────────┐
│ Cancel this booking?                   │
│ Room Birch, Thu 14:00 to 14:30         │
│                                        │
│     [ Keep booking ] [ Cancel booking ]│
└────────────────────────────────────────┘
```

# Key Interactions & States

## Empty state

```text
┌──────────────────────────────┐
│ You have no upcoming         │
│ bookings.                    │
│      [ Find a room ]         │
└──────────────────────────────┘
```

## Released state

```text
┌──────────────────────────────┐
│ Today 09:00   Room Cedar     │
│ Stand-up          (No-show)  │
│ This booking was released    │
│ because no one checked in.   │
└──────────────────────────────┘
```

- Loading state: Three placeholder cards.
- Error state: A banner with the message and a "Try again" button.

# Constraints & Assumptions

- The list follows [My bookings specification](../my-bookings.gui.md).
- Stories: [Check in](../003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) and [Cancel or change](../005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md).
