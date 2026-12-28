# Proposal

## Why

Tenants sometimes pay by check or cash. The app only records payments made through Stripe, so today those tenants still show as owing money, get reminders and late fees, and can even be charged by autopay for rent they already paid. Nobody can see a list of past payments in the app either, so a cash payment leaves no proof.

## What Changes

- Admins can record a check, cash or other payment on any lease (upcoming, current or ended) from the property's Leases tab or a new Payments page for the lease.
- The payment is split like an online one (late fees, deposit, oldest rent) or put toward only one of those. The split is previewed before saving. Money beyond what is owed becomes credit.
- The date received decides whether rent was on time. When it shows a charged late fee should not apply, the form offers to waive it.
- Admins can void a manual payment with a reason. It stops counting but stays in the history.
- Admins and the lease's tenants see a payment history covering online, autopay and manual payments, with who paid.
- Card, bank and autopay payments record who paid and the method from now on.
- Tenants get an email receipt or void notice unless the admin opts out.
- A lease or property with any manual payment, voided ones included, cannot be deleted.

Out of scope: refunding or voiding online payments; editing a manual payment; check photos; bulk entry, import, export or reports; an admin home shortcut; backfilling payer or method on past online payments; naming the payer in the "processing" note for pending bank payments.

## Capabilities

### New Capabilities
- `manual-payments`: recording and voiding payments received outside the app, how they count, and their emails.
- `payment-history`: the list of a lease's payments that admins and its tenants see.

### Modified Capabilities
- `rent-payments`: online payments also record who paid and the method.
- `leases`: a lease with a manual payment, even a voided one, cannot be deleted.
- `property-management`: a property with such a lease cannot be deleted.

## Impact

- **Data:** new `leases/{id}/manual_payments` records; new optional fields on existing payment transactions and on late-fee records. No migration. Firestore rules stay deny-all.
- **API:** new admin-only endpoints to preview, record and void a payment.
- **Pages:** property Leases tab, new lease Payments page, tenant `/payment`.
- **Existing code touched:** Stripe webhook, Checkout and autopay invoice metadata, lease delete checks, email templates.
- **Rollout:** no new secrets, dependencies or Stripe settings.
