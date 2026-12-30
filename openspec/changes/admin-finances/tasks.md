# Tasks

## 1. Stripe fees

- [x] 1.1 Add `src/lib/server/stripeFees.ts` (look up one fee; store it on the recorded invoice) and verify with tests: card fee, no charge, no balance transaction yet, missing invoice, other error
- [x] 1.2 Look up the fee in the webhook after a payment is recorded; verify with handler tests that a failure or timeout still answers 200 with the payment recorded, a redelivery changes nothing, and existing webhook tests pass
- [x] 1.3 Fill in missing fees in the daily job (limit, stop after repeated failures, one warning); verify with handler tests for each spec scenario, and that the job still succeeds when Stripe refuses
- [x] 1.4 Verify with a handler test that no Stripe fee is in the tenant `/payment` response

## 2. MRR snapshots

- [x] 2.1 Add `mrrOf` and verify with unit tests: current, upcoming, ended, prorated month, last day of a lease, two leases on one property
- [x] 2.2 Save the snapshot in the daily job; verify with handler tests: replaced within a month, earlier month kept, month boundary in Eastern time, nothing written when leases cannot be read, save failure reported as an error

## 3. The report

- [x] 3.1 Move the undated-amount rule out of `buildHistory` into a shared helper; verify the existing payment history tests pass unchanged
- [x] 3.2 Add range parsing and the list of offered ranges; verify with unit tests, including January, an unknown range and years with data
- [x] 3.3 Add `buildFinanceReport` for collected, gross, net, unknown fees and undated amounts; verify with unit tests for every collected, deposit, gross/net and disclosure scenario, including a payment without `invoiceId`
- [x] 3.4 Add outstanding, per-property, occupancy and deposits held; verify with unit tests for every scenario, and that property rows add up to the total gross and net
- [x] 3.5 Add `loadFinanceReport`, leaving out and counting unreadable leases; verify with handler tests

## 4. Page and CSV

- [x] 4.1 Add the `/admin/finances` load; verify with handler tests for admin, tenant (401, nothing read) and signed out
- [x] 4.2 Add `/admin/finances/export`; verify with handler tests that its rows equal the page's figures, an empty MRR cell, access, and an error instead of a partial file
- [x] 4.3 Add `MonthlyColumns.svelte` (axis, legend, tooltip on hover, focus and tap, missing months, dark mode); verify with component tests
- [x] 4.4 Build the page to match `design-notes.md`: tiles, range links, charts, monthly table, lists, notices and empty states; verify with component tests for each state
- [x] 4.5 Add "Finances" to the admin navigation and admin home; verify with tests that tenants do not get it

## 5. End to end and docs

- [x] 5.1 Teach the fake Stripe the expanded invoice and add an e2e spec: admin sees seeded figures, switches range and downloads the CSV; a tenant is refused; no horizontal page scroll at 360px
- [x] 5.2 Document the key's read permissions, the fee fill-in and the refund limit in `docs/stripe-setup.md`
- [x] 5.3 Run lint, check, unit, handler and e2e tests, and build
