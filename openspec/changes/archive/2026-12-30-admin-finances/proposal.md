# Proposal

## Why

The app records every lease, payment, late fee and deposit, but the only way to see how the business is doing is to open leases one at a time. Admins cannot see recurring rent, what came in each month, what Stripe kept of it, or who is behind.

## What Changes

- New admin-only page, `/admin/finances`, with:
  - MRR (the monthly rent of every lease in effect today), its change since last month, and its history from saved monthly snapshots.
  - Money collected per month by category (rent, late fees, deposit money kept, transaction fees), with gross and net of Stripe's actual fees.
  - What is owed and overdue, by lease, linking to each lease's payments.
  - A per-property breakdown with gross and net collected, occupancy, listed rent of vacant properties, and deposits held.
  - A range switch: last 12 months, this year, or an earlier year.
- CSV download of the monthly totals for the selected range.
- The actual Stripe fee of each online payment is looked up and stored, for new and past payments.
- The daily job saves an MRR snapshot for the month and fills in missing Stripe fees.
- "Finances" in the admin navigation and on admin home.

Out of scope: expenses and profit; Stripe refunds and dispute fees; per-payment export; custom date ranges; estimated MRR for months before this ships; forecasts.

## Capabilities

### New Capabilities
- `finance-report`: the admin finances page and its CSV: what each figure means, how money is assigned to months, and who can see it.
- `stripe-fees`: finding and storing what Stripe actually charged for each online payment.

### Modified Capabilities
- `access-control`: the admin navigation gains Finances.
- `billing-jobs`: the daily run also saves the month's MRR snapshot and fills in missing Stripe fees.

## Impact

- **Data:** new optional fields on `leases/{id}/recorded_invoices/{invoiceId}`; new server-only collection `finance_snapshots`. No migration. Firestore rules stay deny-all.
- **Routes:** new `/admin/finances` and `/admin/finances/export`.
- **Existing code touched:** Stripe webhook (after a payment is recorded), daily job, navigation, admin home.
- **Rollout:** no new secrets, variables or dependencies. The Stripe key in each environment must be able to read invoices, charges and balance transactions. Production fees are real only once live mode is on (issue 98).
