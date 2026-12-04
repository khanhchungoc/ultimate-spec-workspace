export interface DemoFileEntry {
  content: string;
  modifiedAt: string;
}

export const INITIAL_FILES: Record<string, DemoFileEntry> = {
  'specs/order-settlement.md': {
    modifiedAt: '2026-12-04T09:12:00Z',
    content: `---
title: Order Settlement Specification
status: In Review
priority: P1
owner: Minh Nguyen (Lead BA)
tags:
  - payments
  - settlement
  - clearing
---

# Order Settlement Specification

## 1. Business Overview

This specification defines how approved merchant orders transition from authorization capture to net payout settlement across multi-currency rails.

> [!IMPORTANT]
> Cross-border payouts above USD 25,000 require dual treasury approval before the cut-off batch is released.

See [Settlement Validation Rules](validation-rules.md#settlement-checks) for field-level rejection thresholds and [Fee Schedule Reference](reference/fee-schedule.md) for partner pricing.

## 2. Settlement Rules & SLA

- **BR-101 Cut-off window:** Domestic orders captured before 17:00 UTC settle on T+1; orders captured after cut-off roll to the next business day.
- **BR-102 FX Margin Hold:** Multi-currency orders hold a **2.5% FX buffer** until clearing confirmation returns from the acquiring bank.
- **BR-103 Retry Policy:** Failed payout instructions retry automatically up to **3 times** with exponential back-off before routing to Ops Exceptions.

- [x] Confirm T+1 clearing schedule with Treasury Ops
- [ ] Approve automated fallback for weekend bank holidays
- [ ] Sign off on high-value wire split thresholds

## 3. Currency Validation Matrix

| Rail | CCY | Min | Auto-Release | Cut-Off | FX Buffer | Fallback | Compliance Gate | SLA |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **US-ACH** | USD | 1.00 | 50,000 | 17:00 UTC | 0.0% | Fedwire | OFAC Real-time | T+1 09:00 |
| **EU-SEPA** | EUR | 1.00 | 40,000 | 15:30 UTC | 1.2% | TARGET2 | Sanctions + IBAN | T+1 10:00 |
| **UK-FPS** | GBP | 1.00 | 35,000 | 16:30 UTC | 1.5% | CHAPS | CoP Check | Same-Day |
| **SG-FAST** | SGD | 5.00 | 30,000 | 10:00 UTC | 2.0% | MEPS+ | MAS Tier-2 | Instant |
| **AU-NPP** | AUD | 5.00 | 30,000 | 08:30 UTC | 2.0% | RTGS | AUSTRAC Check | Instant |

## 4. Payout Architecture Snapshot

![Settlement Gateway Console](assets/payout-console.svg)

## 5. End-to-End Settlement Flow

\`\`\`mermaid
flowchart LR
    A[Order Captured] --> B{Risk & Limit Check}
    B -->|Pass| C[Build Net Batch]
    B -->|Hold| D[Treasury Review]
    D -->|Approved| C
    C --> E[Dispatch Payout Rail]
    E --> F[Ledger Reconciled]
\`\`\`

## 6. Clearing Sequence

\`\`\`mermaid
sequenceDiagram
    participant Checkout as Checkout API
    participant Engine as Settlement Engine
    participant Bank as Acquiring Bank
    participant Ledger as Finance Ledger
    Checkout->>Engine: Submit captured order
    Engine->>Bank: Send batch instruction
    Bank-->>Engine: Clearing ACK + FX rate
    Engine->>Ledger: Post net payout journal
    Ledger-->>Checkout: Mark order SETTLED
\`\`\`

## 7. Core Data Model

\`\`\`mermaid
erDiagram
    MERCHANT ||--o{ SETTLEMENT_BATCH : receives
    SETTLEMENT_BATCH ||--|{ PAYOUT_ITEM : contains
    PAYOUT_ITEM }o--|| RAIL_CONFIG : uses
    MERCHANT {
        string merchant_id PK
        string legal_name
        string default_currency
    }
    SETTLEMENT_BATCH {
        string batch_id PK
        date value_date
        decimal net_amount
        string status
    }
    PAYOUT_ITEM {
        string item_id PK
        decimal gross_amount
        decimal fee_amount
    }
\`\`\`
`,
  },

  'specs/validation-rules.md': {
    modifiedAt: '2026-12-04T08:40:00Z',
    content: `---
title: Settlement Validation Rules
status: Approved
priority: P1
tags:
  - compliance
  - validation
---

# Settlement Validation Rules

Shared pre-dispatch checks applied before any batch leaves the Settlement Engine.

## Pre-Auth Checks

All incoming orders must carry an idempotency key and a verified merchant status of \`ACTIVE\`.

## Settlement Checks

Every payout instruction must satisfy all mandatory rules below before release:

| Rule ID | Check Name | Threshold / Condition | On Failure |
| :--- | :--- | :--- | :--- |
| **VAL-01** | Dual Approval Gate | Net payout > **USD 25,000** | Hold for Treasury sign-off |
| **VAL-02** | Beneficiary IBAN / Account | Must match verified onboarding record | Reject batch item immediately |
| **VAL-03** | Velocity Cap | Daily volume < 125% of 30-day rolling mean | Route to Risk Ops queue |
| **VAL-04** | Cut-Off SLA Guard | Batch sealed >= 15 min before rail cut-off | Roll cleanly to next business day |

> [!TIP]
> Ops analysts can override **VAL-03** with a dual-signed ticket, but **VAL-01** and **VAL-02** are hard compliance gates.

## Exception Codes

- \`ERR_HOLD_TREASURY\` — Awaiting second approver signature.
- \`ERR_RAIL_CUTOFF\` — Automatically rescheduled for next T+1 cycle.
`,
  },

  'specs/reference/fee-schedule.md': {
    modifiedAt: '2026-12-03T16:15:00Z',
    content: `---
title: Partner Fee Schedule
status: Approved
tags:
  - pricing
  - finance
---

# Partner Fee Schedule

Standard acquiring and rail fees applied during net settlement calculation.

| Tier | Monthly Volume | Domestic Rail Fee | Cross-Border FX Markup |
| :--- | :--- | :--- | :--- |
| Standard | < $500k | 0.25% + $0.20 | 1.80% |
| Growth | $500k – $5M | 0.18% + $0.15 | 1.25% |
| Enterprise | > $5M | Custom SLA | 0.85% |
`,
  },

  'specs/changelog.md': {
    modifiedAt: '2026-12-04T09:10:00Z',
    content: `# Release Changelog

## v2.4 — December 2026
- Tightened SEPA auto-release threshold for Q1 compliance rollout.
- Added weekend bank-holiday fallback checklist item.
`,
  },
};

// Simulated AI update applied to specs/order-settlement.md during Beat 1 -> Beat 3
export const AI_UPDATED_ORDER_SETTLEMENT = INITIAL_FILES['specs/order-settlement.md'].content
  .replace(
    'Cross-border payouts above USD 25,000 require dual treasury approval before the cut-off batch is released.',
    'Cross-border payouts above USD 20,000 require dual treasury approval and an audit reason code before the cut-off batch is released.'
  )
  .replace(
    '- **BR-101 Cut-off window:** Domestic orders captured before 17:00 UTC settle on T+1; orders captured after cut-off roll to the next business day.',
    '- **BR-101 Cut-off window:** Domestic orders captured before 16:30 UTC settle on T+1; orders captured after cut-off roll to the next business day.'
  )
  .replace(
    '| **EU-SEPA** | EUR | 1.00 | 40,000 | 15:30 UTC | 1.2% | TARGET2 | Sanctions + IBAN | T+1 10:00 |',
    '| **EU-SEPA** | EUR | 1.00 | 50,000 | 15:00 UTC | 1.0% | TARGET2 | Sanctions + IBAN + VOP | T+1 10:00 |'
  )
  .replace(
    '| **SG-FAST** | SGD | 5.00 | 30,000 | 10:00 UTC | 2.0% | MEPS+ | MAS Tier-2 | Instant |',
    '| **SG-FAST** | SGD | 5.00 | 45,000 | 10:30 UTC | 1.5% | MEPS+ | MAS Tier-2 | Instant |'
  );

// Crisp architectural mockup PNG/SVG rendered inside the spec so Beat 4 can drag-snip it cleanly
export const PAYOUT_CONSOLE_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="340" viewBox="0 0 840 340">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="100%" stop-color="#eef2ff"/>
    </linearGradient>
    <linearGradient id="cardBlue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#1d4ed8"/>
    </linearGradient>
  </defs>
  <rect width="840" height="340" rx="14" fill="url(#bg)" stroke="#cbd5e1" stroke-width="1.5"/>
  <!-- Top header bar -->
  <rect x="0" y="0" width="840" height="48" rx="14" fill="#0f172a"/>
  <rect x="0" y="34" width="840" height="14" fill="#0f172a"/>
  <circle cx="24" cy="24" r="6" fill="#ef4444"/>
  <circle cx="44" cy="24" r="6" fill="#f59e0b"/>
  <circle cx="64" cy="24" r="6" fill="#22c55e"/>
  <text x="90" y="29" fill="#f8fafc" font-family="Inter, Segoe UI, sans-serif" font-size="14" font-weight="600">Treasury Settlement Console · Batch #STL-2026-1204</text>
  <rect x="695" y="13" width="124" height="22" rx="11" fill="#1e293b" stroke="#334155"/>
  <circle cx="711" cy="24" r="4" fill="#22c55e"/>
  <text x="722" y="28" fill="#86efac" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">CUT-OFF 16:30 UTC</text>

  <!-- KPI Cards -->
  <rect x="24" y="68" width="186" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="40" y="92" fill="#64748b" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">NET BATCH VOLUME</text>
  <text x="40" y="124" fill="#0f172a" font-family="Inter, Segoe UI, sans-serif" font-size="24" font-weight="700">$1,482,910</text>
  <text x="40" y="146" fill="#16a34a" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">▲ 142 merchant payouts</text>

  <rect x="226" y="68" width="186" height="92" rx="10" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="242" y="92" fill="#64748b" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">FX MARGIN RESERVE</text>
  <text x="242" y="124" fill="#0f172a" font-family="Inter, Segoe UI, sans-serif" font-size="24" font-weight="700">2.50%</text>
  <text x="242" y="146" fill="#2563eb" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">EUR · GBP · SGD · AUD</text>

  <rect x="428" y="68" width="186" height="92" rx="10" fill="#fffbeb" stroke="#fcd34d" stroke-width="1.8"/>
  <text x="444" y="92" fill="#92400e" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="700">DUAL APPROVAL HOLD</text>
  <text x="444" y="124" fill="#b45309" font-family="Inter, Segoe UI, sans-serif" font-size="24" font-weight="700">3 Batches</text>
  <text x="444" y="146" fill="#b45309" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">Threshold &gt; $20,000 USD</text>

  <rect x="630" y="68" width="186" height="92" rx="10" fill="url(#cardBlue)"/>
  <text x="646" y="92" fill="#bfdbfe" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">AUTO-RELEASE SLA</text>
  <text x="646" y="124" fill="#ffffff" font-family="Inter, Segoe UI, sans-serif" font-size="24" font-weight="700">99.4%</text>
  <text x="646" y="146" fill="#dbeafe" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">Avg clearing: 11m 20s</text>

  <!-- Rail queue rows -->
  <rect x="24" y="178" width="792" height="140" rx="10" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
  <text x="42" y="204" fill="#334155" font-family="Inter, Segoe UI, sans-serif" font-size="12" font-weight="700">ACTIVE PAYOUT QUEUE</text>
  <line x1="24" y1="216" x2="816" y2="216" stroke="#e2e8f0"/>

  <text x="42" y="242" fill="#0f172a" font-family="Inter, Segoe UI, sans-serif" font-size="12" font-weight="600">EU-SEPA · Batch #941</text>
  <text x="255" y="242" fill="#475569" font-family="Inter, Segoe UI, sans-serif" font-size="12">€48,200.00</text>
  <rect x="410" y="228" width="112" height="22" rx="11" fill="#dcfce7"/>
  <text x="426" y="243" fill="#166534" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">READY FOR RAIL</text>
  <text x="665" y="242" fill="#64748b" font-family="Inter, Segoe UI, sans-serif" font-size="11">Cut-off 15:00 UTC</text>

  <line x1="42" y1="258" x2="798" y2="258" stroke="#f1f5f9"/>

  <text x="42" y="282" fill="#0f172a" font-family="Inter, Segoe UI, sans-serif" font-size="12" font-weight="600">US-ACH · Batch #942</text>
  <text x="255" y="282" fill="#475569" font-family="Inter, Segoe UI, sans-serif" font-size="12">$31,500.00</text>
  <rect x="410" y="268" width="132" height="22" rx="11" fill="#fef3c7"/>
  <text x="424" y="283" fill="#92400e" font-family="Inter, Segoe UI, sans-serif" font-size="11" font-weight="600">NEEDS 2ND SIGN-OFF</text>
  <text x="665" y="282" fill="#64748b" font-family="Inter, Segoe UI, sans-serif" font-size="11">Rule VAL-01 Hold</text>

  <line x1="42" y1="298" x2="798" y2="298" stroke="#f1f5f9"/>
  <text x="42" y="311" fill="#64748b" font-family="Inter, Segoe UI, sans-serif" font-size="11">Synced with Acquiring Gateway &amp; Finance Ledger</text>
</svg>`;

// ---- README screenshot extras (`?shots` mode only) ----

export const SHOTS_EXTRA_FILES: Record<string, DemoFileEntry> = {
  'specs/refund-flow.md': {
    modifiedAt: '2026-12-02T11:00:00Z',
    content: `---
title: Partial Refund Flow
status: Draft
priority: P2
tags:
  - refunds
---

# Partial Refund Flow

## Acceptance criteria

\`\`\`gherkin
Feature: Partial refund
  Scenario: Refund above the review limit
    Given a settled order of USD 2,400
    When the merchant refunds USD 1,500
    Then the refund is held for Treasury review
\`\`\`
`,
  },
};

// Older versions differ only in plain sentences and table cells, so the comparison reads cleanly.
const CURRENT_ORDER_SETTLEMENT = INITIAL_FILES['specs/order-settlement.md'].content;
const V2_ORDER_SETTLEMENT = CURRENT_ORDER_SETTLEMENT.replace(
  'across multi-currency rails.',
  'across USD and EUR rails.'
)
  .replace('| **US-ACH** | USD | 1.00 | 50,000 |', '| **US-ACH** | USD | 1.00 | 40,000 |')
  .replace('| 16:30 UTC | 1.5% | CHAPS |', '| 17:00 UTC | 1.5% | CHAPS |');
const V1_ORDER_SETTLEMENT = V2_ORDER_SETTLEMENT.replace('| 08:30 UTC | 2.0% |', '| 09:00 UTC | 2.5% |');

export const SHOTS_HISTORY: Record<
  string,
  {
    commits: { hash: string; shortHash: string; subject: string; authorName: string; authorDate: string }[];
    versions: Record<string, string>;
  }
> = {
  'specs/order-settlement.md': {
    commits: [
      { hash: 'a1c9e20', shortHash: 'a1c9e20', subject: 'Raise US-ACH auto-release limit', authorName: 'Minh Nguyen', authorDate: '2026-12-03T15:20:00Z' },
      { hash: '7be41d3', shortHash: '7be41d3', subject: 'Clarify scope after Treasury review', authorName: 'Lan Tran', authorDate: '2026-11-27T10:05:00Z' },
      { hash: '3f08c6a', shortHash: '3f08c6a', subject: 'First draft of settlement spec', authorName: 'Minh Nguyen', authorDate: '2026-11-18T08:40:00Z' },
    ],
    versions: {
      a1c9e20: CURRENT_ORDER_SETTLEMENT,
      '7be41d3': V2_ORDER_SETTLEMENT,
      '3f08c6a': V1_ORDER_SETTLEMENT,
    },
  },
};
