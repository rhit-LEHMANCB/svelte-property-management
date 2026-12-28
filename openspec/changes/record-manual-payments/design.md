# Design

## Context

See proposal.md for motivation and specs/ for behavior. What shapes the approach:

- `computeLedger` (`src/lib/server/billing.ts`) derives everything owed from `payment_history/{year}`, `late_fees/{month}` and `deposit/ledger`. The balance, checkout cap, reminders, late fees and autopay all use it.
- The Stripe webhook is the only writer of payments. Its allocation and writes are inline in the route.
- Existing rent transactions hold only `date`, `amount` and `fee`; late-fee and deposit ones also hold `invoiceId`. All parts of one payment share the same `date` value.
- `monthPaidCents` falls back to `rent - remainingBalance` when an entry has no transaction amounts.

## Goals / Non-Goals

**Goals:** manual payments flow through the existing ledger unchanged; one code path writes payments, whoever records them; voiding is exact.

**Non-Goals:** changing how the ledger computes; rewriting stored payments; a general refund model.

## Decisions

### 1. Write manual payments into the existing records, plus one document per payment
The money goes into the same `payment_history`, `late_fees` and `deposit` transactions as an online payment, each tagged with `manualPaymentId`. The details live in `leases/{id}/manual_payments/{paymentId}`:

`amountCents, method (check|cash|other), checkNumber, methodDescription, receivedDate (YYYY-MM-DD), payerUid, note, applyTo (auto|rent|deposit|lateFees), allocation { lateFees[{month,cents}], depositCents, rent[{month,cents}], creditCents }, waiveFees, waivedFees[{month,cents}], recordedAt, recordedBy, voidedAt, voidedBy, voidReason`

*Alternative:* have the ledger read `manual_payments` as a fourth source. Rejected: every ledger reader and its tests would change, and the paid totals stored on late fees and the deposit would no longer be the whole truth.

### 2. Extract the webhook's write step
`src/lib/server/recordPayment.ts` gets the webhook's allocation-to-writes code: given a transaction, lease, records, ledger, allocation and tags, it writes the late-fee, deposit and rent parts (legacy conversion included). The webhook and the manual path both call it. The webhook's existing tests must pass unchanged before anything is added.

### 3. Dates
Transactions store the received date as noon in the business time zone, so `dayOf` returns that same day in any server time zone and daylight-saving state. Amounts are allocated against what is owed **now**; the received date only drives lateness (`monthPaidByCents`).

### 4. Splitting
`auto` uses `allocate`; `rent` uses `allocate` with `rentOnly`; `deposit` and `lateFees` are filled directly and refused above what is owed. Rent beyond what is owed lands on the month `allocate` already picks, where the ledger counts it as credit. `creditCents` is stored for display only.

### 5. Waiver offer
Pure function `waivableFees(input)`: start with every charged, unwaived fee that still has an unpaid part; assume all are waived, allocate, and keep a fee only if that month's rent, counting this payment when received by the grace deadline, was paid in full by the deadline. If any fee drops out, repeat with the rest until nothing changes. Always empty for `deposit` and `lateFees`. The late-fee record gets the usual `waivedAt`/`waivedBy` plus `waivedByPayment: paymentId`, which is how a void finds only its own waivers.

### 6. Preview is the server's answer, and saving must match it
- `POST /api/lease/[leaseId]/payments/preview` returns the split, credit, waivable fees, resulting balance and money in flight.
- `POST /api/lease/[leaseId]/payments` takes the same fields plus `paymentId`, `waiveFees`, `sendEmail` and `expected` (the previewed split). In one transaction it recomputes the split and answers 409 with the new preview if it differs.
- `POST /api/lease/[leaseId]/payments/[paymentId]/void` takes `reason` and `sendEmail`.

*Alternative:* computing the preview in the browser. Rejected: it would ship ledger internals to the client and could disagree with the server.

### 7. Recorded once
The form creates `paymentId` (a UUID without dashes) when it opens and reuses it on retry. The transaction reads that document first; if it exists the request answers success and sends no email. A new id is made after a 409 or when the form is reopened. If the form was edited after a save whose answer got lost, the same id arrives with other details: that is refused with 409 and says what was recorded.

### 8. Void removes the tagged transactions
In one transaction: read the payment (404 if missing, 409 if void), then for each document it touched, rewrite the array without its transactions and recompute the totals.

- **Rent:** `remainingBalance` = month charge minus what is left. If no transactions remain, the month's entry is **deleted**. Keeping it with a `remainingBalance` would trigger the fallback in `monthPaidCents` and invent money on prorated months.
- **Late fee and deposit:** `paid` is reduced by the voided part.
- **Waivers:** fees with `waivedByPayment` equal to this payment lose their waiver fields.

A voided bounced check can lead to a late fee on the next daily run, as for any rent unpaid after its grace period. A typo is fixed by voiding and re-recording with the same received date before that run, or the re-recording offers the waiver.

### 9. History is derived, not stored twice
`src/lib/server/paymentHistory.ts` builds one list: manual payments from their documents; online ones by grouping untagged transactions across the three records, by `invoiceId` when present, otherwise by exact `date`. Undated or legacy amounts become "Date not recorded" rows. New online transactions carry `invoiceId`, `payerUid` and `method` (`card`, `bank`, `autopay-card`, `autopay-bank`) on every part, which also stops `arrayUnion` from merging two identical payments (part of issue 96).

Older deposit and late-fee parts have an `invoiceId` while their rent part does not, so parts without one join the group with the same `date`.

Two mappers produce the output. The tenant one builds a new object from an allow-list of fields, so a field added later is private by default.

*Alternative:* a new `payments` collection written for every payment. Rejected: it duplicates the ledger's records and would need a backfill.

### 10. Payer and method for online payments
Checkout adds `uid` to its invoice metadata (`paymentMethod` is already there); autopay adds `paymentMethod`. The webhook uses them, then the bank payment record's `uid`, then the user whose `stripeID` is the invoice's customer. A missing payer never blocks recording. `autopayChargeRef` already requires `autopay === 'true'`, so `uid` on Checkout invoices is not mistaken for autopay.

### 11. Emails
Two templates in `email-templates.ts`. They are sent after the transaction commits, one per tenant, awaited, with failures returned as tenant names. They are not retried by the daily job: the admin is told and can contact the tenant.

### 12. Delete protection
`readLeasePayments` also checks for any `manual_payments` document, which covers lease delete, property delete and the edit page together, inside the existing delete transaction.

### 13. UI
`RecordPaymentDialog.svelte` and `VoidPaymentDialog.svelte` open in the shared modal; `PaymentHistory.svelte` is used by both the admin page (`/admin/properties/[propertyId]/leases/[leaseId]/payments`) and `/payment`. The dialogs stay open until the request succeeds, so an error never loses what was typed. See design-notes.md.

## Risks / Trade-offs

- [Refactoring the webhook could change how online payments are recorded] → extraction is its own task and commit, with the existing webhook tests unchanged.
- [An autopay charge or bank payment settles at the same moment a check is recorded] → transactions serialize the writes; the later one becomes credit, and the form warns when it can see it coming.
- [Autopay invoices crashed mid-attempt across the deploy would be re-created with different metadata under the same idempotency key] → existing handling of `StripeIdempotencyError` starts the attempt over; add a test that covers it.
- [A fee waived with one payment stays waived when a different payment that month's on-time rent also relied on is voided] → intended: the admin chose the waiver when recording the first payment, and only voiding that one undoes it.
- [Two old payments with the same timestamp show as one entry] → display only; amounts still add up.
- [Tenants see each other's names and payments] → the user chose this; the note, check number and admin stay private.
- [Leases with long histories make `/payment` heavier] → lists stay small at this scale; the page shows 10 at first.

## Migration Plan

Deploy normally; no data migration. New fields are optional and older code ignores them. If rolled back, recorded manual payments keep counting because they are in the existing records; only the history and void screens disappear.
