---
type: API Specification
title: "Bookings API"
description: "Create, check in, change and cancel Bookings, and search free Rooms."
tags: [requirement, api, business]
timestamp: "2026-11-13T15:00:00Z"
parent_epic: "Room Booking"
---

# Bookings API

## 1. HTTP Method and Endpoint

| Item | Value |
|---|---|
| API Name | Bookings |
| HTTP Method | POST (main operation) |
| Endpoint | `/api/v1/bookings` |
| Version | v1 |
| Consumer(s) | RoomFlow web app and mobile app |

### Related operations

| Method and path | Purpose | Story |
|---|---|---|
| `GET /api/v1/rooms/free` | Search free Rooms | [001](./001-search-available-rooms/001-search-available-rooms.us.md) |
| `POST /api/v1/bookings/{bookingId}/check-in` | Record a Check-in | [003](./003-check-in-to-a-booking/003-check-in-to-a-booking.us.md) |
| `PATCH /api/v1/bookings/{bookingId}` | Change time, Room or title | [005](./005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md) |
| `DELETE /api/v1/bookings/{bookingId}` | Cancel a Booking | [005](./005-cancel-or-change-a-booking/005-cancel-or-change-a-booking.us.md) |

## 2. Summary

The API books a Room for the signed-in Employee.

## 3. Description

The app calls this operation after the Employee selects a Room and a time. The server takes the booker from the sign-in token. The server checks BR-01, BR-02 and BR-04 and overlap before it saves.

## 4. Request Contract

### Headers

| Header | Type | Required | Description | Example |
|---|---|---|---|---|
| Authorization | string | Yes | Sign-in token | `Bearer <token>` |
| Idempotency-Key | UUID | Yes | Stops a double save | `6f1c2a70-0000-4000-8000-000000000001` |

### Request Body Data Dictionary

| Field Path | Description | Data Type | Required | Nullable | Example | Validation / Constraints | Notes |
|---|---|---|---|---|---|---|---|
| `roomId` | Room to book | string | Yes | No | `room-cedar` | Room exists and is active | |
| `start` | Start time | ISO-8601 | Yes | No | `2027-01-05T10:00:00+01:00` | On a 15-minute Slot, in the future | Office time zone |
| `durationMinutes` | Length | integer | Yes | No | `60` | 15 to 240, step 15 | BR-01 |
| `title` | Meeting title | string | Yes | No | `Sprint planning` | 1 to 80 characters | |
| `notes` | Booker notes | string | No | Yes | `Bring adapters` | At most 500 characters | |

### Sample Request

```json
{
  "roomId": "room-cedar",
  "start": "2027-01-05T10:00:00+01:00",
  "durationMinutes": 60,
  "title": "Sprint planning"
}
```

## 5. Processing Rules

1. **Input validation**: IF a field is missing or out of range, THEN return `400` with the error code below.
2. **Limit**: IF the Employee has 5 future Bookings, THEN return `409 BOOKING_LIMIT_REACHED`.
3. **Large Room**: IF the Room has more than 20 seats, THEN return `422 APPROVAL_REQUIRED`.
4. **Overlap**: IF any Slot is taken, THEN return `409 ROOM_TAKEN`.
5. **Save**: Store the Booking as `Confirmed` and send the calendar entry. IF the calendar call fails, THEN keep the Booking and retry 3 times.

## 6. Response Contract

### HTTP 201 - Created

| Field Path | Description | Data Type | Required | Nullable | Example | Validation / Constraints | Notes |
|---|---|---|---|---|---|---|---|
| `bookingId` | New Booking | string | Yes | No | `bkg-1042` | Unique | |
| `status` | Booking state | string | Yes | No | `Confirmed` | Confirmed, CheckedIn, Completed, Cancelled, NoShow | |
| `checkInOpensAt` | Start of the window | ISO-8601 | Yes | No | `2027-01-05T09:50:00+01:00` | 10 minutes before start | |

### Sample Response

```json
{
  "bookingId": "bkg-1042",
  "status": "Confirmed",
  "checkInOpensAt": "2027-01-05T09:50:00+01:00"
}
```

## 7. Error Responses

| HTTP Status | Error Code | Message | When Returned |
|---|---|---|---|
| 400 | INVALID_SLOT | Enter a start time on a 15-minute slot. | Start not on a Slot |
| 400 | INVALID_DURATION | A booking must last from 15 minutes to 4 hours. | BR-01 broken |
| 400 | TITLE_REQUIRED | Enter a meeting title. | Empty title |
| 401 | UNAUTHENTICATED | Sign in to search for rooms. | Missing or expired token |
| 403 | NOT_BOOKER | Only the person who booked this room can change it. | Another person changes or cancels |
| 409 | ROOM_TAKEN | This room was just booked. Choose another room or time. | Overlap |
| 409 | BOOKING_LIMIT_REACHED | You already have 5 future bookings. Cancel one to book again. | BR-02 |
| 409 | CHECK_IN_CLOSED | Check-in closed. The room was released as a no-show. | Late Check-in |
| 422 | APPROVAL_REQUIRED | This room has more than 20 seats. Send an approval request to book it. | BR-04 |
| 503 | SERVICE_UNAVAILABLE | We could not save your booking. Try again. | Storage failure |

## 8. Assumptions and Open Questions

### Assumptions

| ID | Assumption | Impact if Wrong |
|---|---|---|
| A01 | The sign-in token identifies the Employee. | The API needs a booker field and a permission check. |

### Open Questions

| ID | Question | Needed For |
|---|---|---|
| Q01 | Does the series request use a separate operation? | [Repeat a booking weekly](./006-repeat-a-booking-weekly/006-repeat-a-booking-weekly.us.md) |
