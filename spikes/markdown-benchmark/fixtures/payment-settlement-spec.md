# Payment Settlement & Reconciliation Specification sdfg

> IMPORTANT<br>This specification defines the end-of-dayasdf asd f (EOD) settlement flow between the Core Ledger, Payment Gateway, and Partner Clearing Banks. All **MUST** requirements are mandatory for Pha<u>se 1 go-live.</u>

## 1. Overview & Scope

The Settlement Engine **MUST** process all captured *transactions *within 15 minutes of the daily cutoff window (`17:00 UTC`). Any transaction received after cutoff **MUST** be queued for the next business day (`T+1`) unless marked as `PRIORITY_SAME_DAY`.

For related validation rules, see [Validation Rules](./other-spec.md#validation-rules).


![Flow](./assets/flow.png)

![Settlement Sequence](./diagrams/settlement-sequence.html)

---

## 2. Business Rules & Requirements

1. **Batch Aggregation**
2. The engine **MUST** group transactions by `currency`, `merchant_id`, and `clearing_partner`.
3. Net settlement amount **MUST NOT** be negative after fee deduction; negative batches **MUST** trigger a `HOLD_FOR_REVIEW` status.
4. Multi-currency conversions **SHOULD** use the locked FX rate from authorization time, **MAY**
5. fall back to EOD spot rate if `fx_lock_expired = true`.
6. **Idempotency & Retries**
7. Every settlement batch **MUST** carry a deterministic `batch_id` (`YYYYMMDD-{partner}-{seq}`).
8. Duplicate submissions with the same `batch_id` **MUST** return `200 OK` with the original receipt, **MUST NOT** re-debit the clearing account.
9. **Fee & Tax Handling**
10. Platform fees are calculated as `2.9% + \$0.30` per captured transaction.
11. ~~Legacy flat-fee overrides~~ are deprecated and **MUST NOT** be applied to new merchants.

### 2.1 Operational Checklist

- Confirm daily cutoff schedule with Treasury Operations
- Define `HOLD_FOR_REVIEW` alert routing to Slack `#ops-settlement`
- Verify Partner Bank SFTP PGP key rotation procedure
- Sign off on `T+1` holiday calendar fallback

> WARNING<br>Changing the cutoff window after `16:45 UTC` **MUST** require dual-control approval from both Finance Ops and On-Call Engineering.

---

## 3. Data Mapping Specification

Comment

---

<!-- table-config: freeze=2 -->
| Field ID | Source System | Source Path | Target Column | Data Type | Nullable | Transformation / Rule | Example |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| STL-001 | Core Ledger | tx.id | transaction_id | UUID | No | Direct 1:1 copy; MUST be unique | 9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d |
| STL-002 | Core Ledger | tx.merchant.id | merchant_id | VARCHAR(32) | No | Uppercase trim | MERCH_88412 |
| STL-003 | Payment Gateway | capture.amount_minor | gross_amount | BIGINT | No | Minor units (cents); MUST be > 0 | 15000 |
| STL-004 | *Payment *Gateway | capture.currency | currency_code | CHAR(3) | No | ISO-4217 uppercase | USD |
| STL-005 | Fee Engine | fee.total_minor | fee_amount | BIGINT | No | round(gross * 0.029) + 30 | 465 |
| STL-006 | Settlement Engine | (computed) | net_amount | BIGINT | No | gross_amount - fee_amount | 14535 |
| STL-007 | Partner Bank | **bank.routing_num** | routing_code | VARCHAR(16) | Yes | Blank for CARD_NETWORK<br>Required for ACH_WIRE | 021000021 |
| STL-008 | Core Ledger | tx.fx.rate | fx_rate_applied | DECIMAL(12,6) | Yes | 1.000000 when same currency | 1.084500 |
| STL-009 | Settlement Engine | (computed) | batch_id | VARCHAR(64) | No | {YYYYMMDD}-{partner}-{seq} | 20261201-CHASE-001 |
| STL-010 | Core Ledger | tx.captured_at | captured_utc | TIMESTAMP | No | ISO-8601 UTC<br>Truncated to seconds | 2026-12-01T16:55:12Z |
| STL-011 | Ops Portal | override.reason | manual_note | TEXT | Yes | Sanitized plain text; max 500 chars |  |
| STL-012 | Settlement Engine | (system) | status | ENUM | No | PENDING, SENT, SETTLED, HOLD | SETTLED |

## 4. Validation Matrix

<!-- table-config: widths=76,146,322,120,179,140 -->
| Rule ID | Field / Scope | Condition | Severity | Error Code | Col 6 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | `gross_amount` | Value **MUST** be `> 0` and `<= 100000000` | **MUST** | `ERR_INVALID_AMOUNT` |  |
| `VAL-02` | `currency_code` | **MUST** exist in active `supported_currencies` table | **MUST** | `ERR_UNSUPPORTED_CCY` |  |
| `VAL-03` | `routing_code` | **MUST NOT** be blank when `rail = 'ACH_WIRE'` | **MUST** | `ERR_MISSING_ROUTING` |  |
| `VAL-04` | `net_amount` | If `net_amount <= 0`, batch **MUST** move to `HOLD` | **MUST** | `ERR_NEGATIVE_NET` |  |
| `VAL-05` | `fx_rate_applied` | **SHOULD** warn if `abs(spot - locked) > 2%` | **SHOULD** | `WARN_FX_DRIFT` |  |
| `VAL-06` | `batch_id` | **MUST** match regex `^\d{8}-[A-Z0-9]+-\d{3}$` | **MUST** | `ERR_BAD_BATCH_ID` |  |
| `VAL-07` | `manual_note` | **SHOULD** strip HTML tags before persistence | **SHOULD** | `WARN_NOTE_SANITIZED` |  |
| `VAL-08` | `captured_utc` | **MUST NOT** be in the future (`> now() + 60s`) | **MUST** | `ERR_FUTURE_TIMESTAMP` |  |
|  | aa |  |  |  |  |

| Rule ID | Field / Scope | Condition | Severity | Error Code |
| :--- | :--- | :--- | :--- | :--- |
| `VAL-01` | `gross_amount` | Value **MUST** be `> 0` and `<= 100000000` | **MUST** | `ERR_INVALID_AMOUNT` |
| `VAL-02` | `currency_code` | **MUST** exist in active `supported_currencies` table | **MUST** | `ERR_UNSUPPORTED_CCY` |
| `VAL-03` | `routing_code` | **MUST NOT** be blank when `rail = 'ACH_WIRE'` | **MUST** | `ERR_MISSING_ROUTING` |
| `VAL-04` | `net_amount` | If `net_amount <= 0`, batch **MUST** move to `HOLD` | **MUST** | `ERR_NEGATIVE_NET` |
| `VAL-05` | `fx_rate_applied` | **SHOULD** warn if `abs(spot - locked) > 2%` | **SHOULD** | `WARN_FX_DRIFT` |
| `VAL-06` | `batch_id` | **MUST** match regex `^\d{8}-[A-Z0-9]+-\d{3}$` | **MUST** | `ERR_BAD_BATCH_ID` |
| `VAL-07` | `manual_note` | **SHOULD** strip HTML tags before persistence | **SHOULD** | `WARN_NOTE_SANITIZED` |
| `VAL-08` | `captured_utc` | **MUST NOT** be in the future (`> now() + 60s`) | **MUST** | `ERR_FUTURE_TIMESTAMP` |

---

## 5. Sequence & Technical Payloads

### 5.1 High-Level Flow (Mermaid)

```mermaid
sequenceDiagram
    participant L as Core Ledger
    participant S as Settlement Engine
    participant B as Partner Bank
    L->>S: Fetch captured transactions (<= 17:00 UTC)
    S->>S: Group by merchant + currency & compute net
    alt Net Amount > 0
        S->>B: Submit batch_id + encrypted instruction
        B-->>S: 202 Accepted (ack_ref)
    else Net Amount <= 0
        S->>S: Mark batch HOLD_FOR_REVIEW
    end
```

### 5.2 Sample Batch Payload (`JSON`)

```json
{
  "batch_id": "20261201-CHASE-001",
  "currency": "USD",
  "transaction_count": 42,
  "gross_amount_minor": 630000,
  "fee_amount_minor": 19530,
  "net_amount_minor": 610470,
  "settlement_rail": "ACH_WIRE"
}
```

### 5.3 Reconciliation Query (`SQL`)

```sql
SELECT
    batch_id,
    currency_code,
    COUNT(*) AS tx_count,
    SUM(net_amount) AS total_net_minor
FROM settlement_ledger
WHERE status = 'SETTLED'
  AND settled_date = CURRENT_DATE
GROUP BY batch_id, currency_code
ORDER BY batch_id ASC;
```

---

## 6. Sign-Off & Revision History

#### 6.1 Stakeholder Approval

- **Product Owner:** Pending review of `VAL-05` FX drift threshold.
- **Finance Operations:** Approved `17:00 UTC` cutoff and `HOLD_FOR_REVIEW` escalation.
- Sub-note: Weekend batches **MAY** run on Sunday `22:00 UTC` if volume exceeds `10,000` items.
- Escalation contact: `oncall-treasury@example.com`. asd fad f

> "Every settlement batch must be auditable end-to-end without manual spreadsheet reconciliation." — *Architecture Principle #4*
