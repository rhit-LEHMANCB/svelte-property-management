## Why

An audit of the dev site on 2026-12-28 found that autopay and the daily job ran correctly for 74 days, but also found four problems on paths dev had not exercised:

- After four failed attempts the tenant is told autopay will not try again for the payment. The late fee charged a few days later counted as a new due date, so autopay charged the rent (plus the fee) up to four more times.
- The daily job's warnings were stored in Firestore only: not logged, not in the response, not sent to anyone.
- An autopay charge that Stripe says is paid, but whose webhook event was lost, was left without a warning. The lease kept showing the money as owed.
- The Stripe setup doc left out three webhook events the app handles. On dev, a failed bank payment went unnoticed for 7 days.

## What Changes

- Autopay's attempts belong to rent and deposit due dates. A late fee joins them and does not restart them, or charge a tenant's capped amount twice. It has attempts of its own only when nothing else is owed. The next rent or deposit due date still starts new attempts for everything overdue. The give-up email says so.
- The daily job logs its warnings, counts them in its response, and emails errors and warnings to every admin: an error at most once a day, an unchanged warning once a week.
- The daily job warns about autopay invoices paid at Stripe but not recorded after a day. Late fees wait for them, as they do for pending charges.
- `docs/stripe-setup.md` lists all five webhook events and what breaks without each.

## Capabilities

### Modified Capabilities
- `autopay`: retries and giving up when a late fee is added; reporting paid charges that were not recorded.
- `billing-jobs`: errors and warnings reach the admins.

## Impact

- Code: `autopay.ts`, `autopayCharge.ts`, `billingJob.ts`, new `jobAlerts.ts` and `adminEmails.ts`, `email-templates.ts`, the daily job route.
- Data: one new server-only document, `_jobs/daily-alerts`. No migration, no rules change, no new environment variables.
- Existing charge records need no migration. A charge the old code dated to a late fee is no longer matched, so a tenant with one could get new attempts for what is still owed, once, never above the balance. Dev has none; check production before release.
