---
title: "Settlement Reconciliation Edge Cases (v2)"
domain: "Payments / Checkout / v2 / Edge Cases"
status: "Draft"
---

# Settlement Reconciliation (v2)

## 1. Purpose

Covers end-of-day batch reconciliation between internal ledger entries and acquiring bank settlement files across partial captures, multi-currency FX adjustments, and chargeback reversals.

## 2. Reconciliation States

### 2.1 State Transition Matrix

| State | Trigger | Next State | Ledger Action | Retry Policy | Alerting |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `PENDING` | Settlement file ingested | `MATCHED` | None | N/A | None |
| `PENDING` | Amount mismatch > 1 minor unit | `DISCREPANCY` | Hold payout | Manual review | P2 Ops Slack |
| `PENDING` | Missing acquirer record after T+2 | `UNMATCHED` | Flag suspense | Auto-retry 3x | P1 Finance |
| `DISCREPANCY` | FX rounding within tolerance | `MATCHED` | Post FX variance | N/A | Daily digest |
| `DISCREPANCY` | Confirmed duplicate capture | `REVERSED` | Issue refund | Idempotent | P2 Merchant |
| `UNMATCHED` | Delayed T+3 batch arrives | `MATCHED` | Release hold | N/A | Clear P1 |
| `REVERSED` | Chargeback won | `SETTLED` | Credit merchant | N/A | Notify |

### 2.2 Long Field Mapping Table

| Internal Field | Acquirer Column | Type | Nullable | Transformation Rule | Default |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `txn_id` | `MERCHANT_REF` | `string(64)` | No | Trim leading/trailing spaces | — |
| `auth_code` | `AUTH_CD` | `string(12)` | Yes | Uppercase ASCII | `null` |
| `gross_minor` | `GROSS_AMT` | `int64` | No | Multiply decimal by `10^exponent` | `0` |
| `fee_minor` | `INTERCHANGE_FEE` | `int64` | No | Sum interchange + scheme fee | `0` |
| `net_minor` | `NET_SETTLE` | `int64` | No | `gross_minor - fee_minor` | `0` |
| `settle_ccy` | `SETTLE_CCY` | `char(3)` | No | Validate ISO-4217 | `USD` |
| `fx_rate` | `FX_RATE` | `decimal(12,6)` | Yes | `1.000000` when `txn_ccy == settle_ccy` | `1.000000` |
| `batch_date` | `SETTLE_DT` | `date` | No | Parse `YYYY-MM-DD` UTC | — |
| `arn` | `ACQ_REF_NUM` | `string(23)` | Yes | Preserve leading zeros | `null` |
| `scheme` | `CARD_BRAND` | `enum` | No | Map `VI->VISA`, `MC->MASTERCARD` | `OTHER` |
| `capture_seq` | `CAP_SEQ` | `int32` | No | 1-based partial capture index | `1` |
| `reconciled_at` | — | `timestamp` | Yes | Server UTC timestamp on match | `null` |

## 3. Operational Runbook

### 3.1 Cutover Checklist

1. Freeze v1 batch ingestion 15 minutes before UTC midnight.
2. Drain dead-letter queue for `settlement.discrepancy.v1`.
3. Enable v2 parser feature flag per acquirer (`stripe`, `adyen`, `checkout`).
4. Verify zero `UNMATCHED` spikes in Grafana for 24 hours.
