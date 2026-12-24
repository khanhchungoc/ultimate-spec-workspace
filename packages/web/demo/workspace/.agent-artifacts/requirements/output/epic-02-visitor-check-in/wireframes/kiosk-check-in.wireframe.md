# User Role / Persona

- Visitor in the lobby. The Receptionist helps when needed.

# Primary Goal

- Check in with a Visitor pass and tell the Host.

# Context / Use Case

- The visitor arrives at the Office and stands at the lobby kiosk.

# Platform

- Tablet kiosk (main). Narrow phone-size layout for small kiosk devices.

# Screen Inventory

- Welcome and scan
- Type pass code
- Confirm details
- Result

# Per-Screen Layout

## Welcome and scan (wide layout)

```text
┌────────────────────────────────────────────────────────────────┐
│ RoomFlow                                          North Office │
├────────────────────────────────────────────────────────────────┤
│  Welcome. Please check in.      ┌──────────────────────────┐   │
│                                 │                          │   │
│  1. Open your pass email.       │    Hold your QR code     │   │
│  2. Hold the code to the        │      inside the box      │   │
│     camera.                     │                          │   │
│                                 └──────────────────────────┘   │
│  [ Type the pass code ]           [ Call reception ]           │
└────────────────────────────────────────────────────────────────┘
```

## Confirm details (wide layout)

```text
┌────────────────────────────────────────────────────────────────┐
│ Is this you?                                                   │
├────────────────────────────────────────────────────────────────┤
│  Visitor   Sample Visitor                                      │
│  Host      Product Lead                                        │
│  Date      3 December 2026                                     │
│                                                                │
│  [ ] I accept the privacy notice. Data is kept for 30 days.    │
│                                                                │
│  [ Not me ]                                     [ Check in ]   │
└────────────────────────────────────────────────────────────────┘
```

## Type pass code (narrow layout)

```text
┌──────────────────────────┐
│ North Office             │
├──────────────────────────┤
│ Type your pass code      │
│                          │
│  [ K ][ 7 ][ M ]         │
│  [ P ][ 4 ][ _ ]         │
│                          │
│ [      Continue        ] │
│ [   Scan QR instead    ] │
│ [    Call reception    ] │
└──────────────────────────┘
```

## Result (narrow layout)

```text
┌──────────────────────────┐
│ North Office             │
├──────────────────────────┤
│          [ OK ]          │
│                          │
│ You are checked in.      │
│ Your host is on the way. │
│                          │
│ Returns in 20 seconds.   │
│ [        Done          ] │
└──────────────────────────┘
```

# Key Interactions & States

- Empty state: the start screen waits for a scan.

```text
┌──────────────────────────────────────┐
│ Ready. Hold your QR code to scan.    │
└──────────────────────────────────────┘
```

- Loading state: the kiosk checks the pass.

```text
┌──────────────────────────────────────┐
│ Checking your pass...                │
└──────────────────────────────────────┘
```

- Error state: wrong day, wrong Office, unknown code or no network.

```text
┌──────────────────────────────────────┐
│ ! This pass is not for today.        │
│   Please call reception.             │
│   [ Call reception ]   [ Start over ]│
└──────────────────────────────────────┘
```

# Constraints & Assumptions

- The kiosk clears all visitor details after 20 seconds without input.
- Field rules are in the [GUI Specification](../kiosk-check-in.gui.md).
- The flow supports [story 003](../003-check-in-at-the-kiosk/003-check-in-at-the-kiosk.us.md).
