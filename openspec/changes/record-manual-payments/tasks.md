# Tasks

## 1. Shared recording code

- [ ] 1.1 Extract the webhook's late-fee, deposit and rent writes into `src/lib/server/recordPayment.ts` and call it from the webhook; verify `tests/handlers/rent-payments.test.ts`, `bank-payments.test.ts` and `autopay-charging.test.ts` pass without edits
- [ ] 1.2 Tag online transactions with `invoiceId`, `payerUid` and `method`, resolving the payer from metadata, bank payment record, then Stripe customer; add `uid` to Checkout and `paymentMethod` to autopay invoice metadata; verify with handler tests for card, bank, autopay card and bank, an old invoice, an unknown customer and two identical payments
- [ ] 1.3 Cover an autopay attempt resumed after the metadata change (idempotency error starts over) with a handler test

## 2. Recording manual payments

- [ ] 2.1 Add input parsing and validation (amount, date range, method details, payer, note) and verify with unit tests for each limit in the spec
- [ ] 2.2 Add the split for automatic, rent, deposit and late fees with credit, and verify with unit tests for each spec scenario
- [ ] 2.3 Add `waivableFees` and verify with unit tests: on time, received late, partial payment, credit counted, several months, unticked box
- [ ] 2.4 Add the preview endpoint, including money in flight; verify with handler tests, including 401 for tenants and signed-out callers and 404 for an unknown lease
- [ ] 2.5 Add the record endpoint (one transaction, `expected` check, repeat submissions, waivers); verify with handler tests for each scenario, a 409 on a changed balance, a repeated submission, and that a covered lease is not charged by autopay or given a late fee in the daily job

## 3. Voiding

- [ ] 3.1 Add the void endpoint; verify with handler tests: full and prorated month (exact amount owed again), mixed online and manual month, deposit before and after settlement, late-fee part, waiver restored, separate waiver kept, blank reason, already void, unknown payment, tenant refused
- [ ] 3.2 Count manual payments, voided included, in `readLeasePayments`; verify lease delete, property delete and the edit page with handler tests

## 4. Emails

- [ ] 4.1 Add the receipt and void templates; verify with template tests that they name Lehman Family LLC, escape typed text, and contain no check number, note or admin name
- [ ] 4.2 Send them after recording or voiding, respecting the opt-out and reporting failures; verify with handler tests, including one failed address and no email on a repeated submission

## 5. Payment history

- [ ] 5.1 Add `paymentHistory.ts` (grouping, older and undated payments, payer names, admin and tenant mappers); verify with unit tests, including that the tenant result has exactly the allowed fields
- [ ] 5.2 Load the tenant history on `/payment` for every lease the tenant is on; verify with handler tests that another lease's payments and private fields are never in the response

## 6. Admin screens

- [ ] 6.1 Build `RecordPaymentDialog.svelte` to match the approved mockup (preview, credit note, waiver box, in-flight warning, field errors, 409 review state); verify with component tests and `npm run check`
- [ ] 6.2 Add "Record payment" and "Payments" to each lease in the Leases tab, refreshing the balance after saving; verify with an e2e test
- [ ] 6.3 Build `PaymentHistory.svelte` and the lease Payments page with `VoidPaymentDialog.svelte`; verify with an e2e test that records, voids and checks the balance, and a 404 test for a wrong property

## 7. Tenant screen

- [ ] 7.1 Show the history on `/payment` with "Show all" and the Stripe portal link kept; verify with an e2e test for a recorded and a voided payment
- [ ] 7.2 Check the new screens at phone and desktop width, by keyboard, and in light and dark contrast; verify by extending the page-layout and ui-accessibility e2e specs

## 8. Integration

- [ ] 8.1 Run `npm run lint`, `npm run check`, `npm test`, `npm run test:e2e`, `npm run build` and `npm run check:server`; verify all pass
