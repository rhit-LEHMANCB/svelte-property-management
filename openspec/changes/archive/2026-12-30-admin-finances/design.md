# Design

## Context

See proposal.md for motivation and specs/ for behavior. What shapes the approach:

- Everything owed comes from `computeLedger` (`src/lib/server/billing.ts`), fed by `loadLedgerRecords`. `adminAttention` already reads every lease this way and tolerates one that fails.
- Money lives in transactions on `payment_history/{year}`, `late_fees/{month}` and `deposit/ledger`, each with `date`, `amount`, and (on the first part of an online payment) the tenant's `fee`. Voiding a manual payment removes its transactions. Pending payments are not there until they settle.
- The webhook writes `leases/{id}/recorded_invoices/{invoiceId}` with only `recordedAt` (the invoice's creation time), for every online payment since that guard was added.
- Older rent transactions have no `invoiceId`; their `date` equals the invoice's creation time, except bank payments, which are dated when the tenant paid.
- Stripe requests pin API version 2023-10-16, where an invoice has `charge`.

## Goals / Non-Goals

**Goals:** figures that agree with the lease pages because they use the same records and functions; one computation behind the page and the CSV; stored fees, so opening the page never calls Stripe.

**Non-Goals:** a general reporting engine; changing how payments are recorded; caching.

## Decisions

### 1. A pure report builder
`src/lib/server/finances.ts` has `buildFinanceReport(input)`: leases with their ledger records and recorded invoices, properties, snapshots, range and `now` in; plain numbers in cents out. `loadFinanceReport(range, now)` does the reads around it. The page and the CSV both use the loader, so they cannot disagree, and the rules are unit-testable without Firestore.

*Alternative:* running totals updated on every payment. Rejected: voids, settlements and late webhooks would each need to adjust them, and any miss makes them silently wrong.

### 2. Income comes straight from transactions
Rent, late-fee and tenant-fee amounts are summed per `dayOf(transaction.date)` month. Undated amounts, legacy ones and stored totals above their transactions go to one `undatedCents`, following the same rule as `buildHistory` in `paymentHistory.ts`; that rule moves into a shared helper so there is one copy. Deposit transactions add only their `fee`. Kept deposits come from `settlement.deductions`, dated by `settlement.recordedAt`.

A settlement that no longer matches the deposit paid (its payment was voided) is not "settled"; its deductions are not counted, matching `computeLedger`.

### 3. Fees live on the recorded invoice
`recorded_invoices/{id}` gains `stripeFeeCents` (integer) or `stripeFeeUnavailable: true`. It is server-only, already one per payment, and no tenant mapper reads it.

*Alternative:* on the transaction. Rejected: transactions are array elements, so adding a field means rewriting money records.

A fee's month is that of the transaction with the same `invoiceId`; failing that, a transaction whose date equals when the bank payment of that invoice was started or created (`bank_payments`), or `recordedAt`; failing that, `recordedAt` itself. An online payment matching no recorded invoice is counted as unknown.

### 4. Looking up a fee
`src/lib/server/stripeFees.ts`: `lookUpStripeFee(invoiceId)` retrieves the invoice with `expand: ['charge.balance_transaction']` and returns the balance transaction's `fee`, 0 when the paid invoice has no charge, "pending" when the charge has no balance transaction yet, or "unavailable" for `resource_missing`. Everything else throws.

- **Webhook:** after the transaction commits with `recorded`, look up and store in a try/catch with a 5-second timeout and no retries. Failure is logged only.
- **Daily job:** after the lease loop, collect recorded invoices with neither field, look up at most 100 a run, a few at a time, extending the job lock. After 5 failures in a row, or 20 seconds, it stops, so a Stripe outage or a slow Stripe does not hold the job. One warning with the count.

*Alternative:* a one-off migration for past payments. Rejected: it would call Stripe during a deploy, and the daily job must fill gaps anyway.

### 5. Snapshots
`finance_snapshots/{YYYY-MM}`: `{ mrrCents, leases, day, updatedAt }`, set by the daily job from the lease documents it already read. A run whose lease read failed writes nothing, so an outage never saves 0. MRR is one function, `mrrOf(leases, today)`, used by the job and the page.

### 6. Routes and range
`/admin/finances?range=12m|YYYY` renders on the server; the range switch is plain links, so it works before hydration and is shareable. `/admin/finances/export?range=` is a `+server.ts`; layouts do not guard endpoints, so both call `getAdminUserDataOrError` before reading anything. Amounts are plain decimals. The CSV holds no typed text, so there is nothing to escape as a formula. Both responses are `cache-control: private, no-store`.

### 7. Charts are hand-drawn SVG
`src/lib/Components/Finances/MonthlyColumns.svelte` draws both charts (columns, one or two series) with a tooltip on hover, focus and tap. No chart library is added. Collected shows two series, "Rent" and "Other income" (late fees, deposits kept, transaction fees), because rent dwarfs each of the others; the table has all four. MRR is a separate single-series chart, never a second axis. Colors are the theme's primary and warning steps, checked for contrast and color-vision separation on the card surface in both modes: primary-600 and warning-900 in light, primary-400 and warning-800 in dark.

### 8. Lists reuse `DataList`
Outstanding and per-property lists use the existing `DataList` for sorting, search, paging and the phone layout.

## Risks / Trade-offs

- [Reads every lease's records on each view] → same cost pattern as admin home, fine at this scale; noted in the loader's comment.
- [A restricted Stripe key may not read charges or balance transactions] → the daily warning says so; the page says net is incomplete; rollout note in `docs/stripe-setup.md`.
- [Refunds made in the Stripe dashboard are not known to the app] → already true for balances; out of scope and stated in the docs.
- [An edited rent changes MRR from that day only] → that is why snapshots are stored.
- [A month's snapshot is from the last run of that month, at 6:00] → a lease ending on the last day still counts for that month.
- [Extra Stripe call in the webhook] → after commit and time-limited, so it cannot delay or lose a payment.

## Migration Plan

Deploy normally. The first daily run afterwards saves the first snapshot and fills in past fees; until then the page says fees are unknown and history has not started. An admin can start that run by hand. Rolling back leaves unused fields and one unused collection.
