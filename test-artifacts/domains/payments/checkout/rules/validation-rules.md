---
title: "Checkout Validation Rules"
domain: "Payments / Checkout"
status: "Approved"
---

# Payments Checkout Specification

## Overview

Defines synchronous and asynchronous validation rules executed before payment authorization.

## Validation Rules

> [!IMPORTANT]
> Rules `VAL-001` through `VAL-015` are enforced at the API gateway and checkout service boundary.

| Rule ID | Field | Constraint | Error Code | HTTP Status | Remediation |
| :--- | :--- | :--- | :--- | :--- | :--- |
| VAL-001 | `amount` | Must be integer > 0 in minor units | `ERR_INVALID_AMOUNT` | 400 | Convert decimal to minor units |
| VAL-002 | `currency` | ISO-4217 uppercase 3-letter code | `ERR_UNSUPPORTED_CCY` | 400 | Check merchant currency allowlist |
| VAL-003 | `idempotencyKey` | UUIDv4 required on all POSTs | `ERR_MISSING_IDEM` | 400 | Generate per-attempt UUID |
| VAL-004 | `merchantId` | Active merchant in `LIVE` state | `ERR_MERCHANT_INACTIVE` | 403 | Verify onboarding status |
| VAL-005 | `returnUrl` | HTTPS same-origin or allowlisted | `ERR_INVALID_RETURN` | 400 | Reject `javascript:` or open redirects |
| VAL-006 | `cardBin` | 6–8 digits, Luhn-valid PAN | `ERR_INVALID_CARD` | 422 | Prompt user to re-enter card |
| VAL-007 | `expiryMonth` | `01`–`12`, not in past | `ERR_CARD_EXPIRED` | 422 | Request updated expiry |
| VAL-008 | `cvv` | 3 digits (4 for Amex) | `ERR_INVALID_CVV` | 422 | Mask in logs; never persist |
| VAL-009 | `billingCountry` | ISO-3166-1 alpha-2 | `ERR_INVALID_COUNTRY` | 400 | Map country selector to ISO-2 |
| VAL-010 | `customerEmail` | Valid RFC-5322 address <= 254 chars | `ERR_INVALID_EMAIL` | 400 | Trim whitespace before check |

## Error Codes

All error responses follow RFC 9457 Problem Details (`application/problem+json`).
