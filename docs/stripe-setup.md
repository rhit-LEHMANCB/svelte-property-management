# Stripe setup

The app reads two Stripe values, `STRIPE_API_KEY` and `STRIPE_ENDPOINT_SECRET`. They are set per
environment in GitHub (`develop` and `production` environments) and in `.env` for local work.

## Which key goes where

| Environment   | Firebase project       | `STRIPE_API_KEY`                                                 | Webhook endpoint                                       |
| ------------- | ---------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Local / tests | emulator (`demo-*`)    | test-mode (`sk_test_` / `rk_test_`)                              | none (tests use a fake)                                |
| Dev           | `lehman-realty-dev`    | test-mode key from a **separate dev sandbox**                    | `https://lehman-realty-dev.web.app/api/stripe/webhook` |
| Production    | the production project | live-mode key (`sk_live_` / `rk_live_`) once live mode is active | `<production domain>/api/stripe/webhook`               |

`STRIPE_ENDPOINT_SECRET` is the signing secret (`whsec_...`) of the webhook endpoint in the same
Stripe account and mode as the key.

## Webhook events

Every webhook endpoint (dev and live) must be subscribed to all five:

| Event                                      | What breaks without it                                                                                                                                |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `invoice.payment_succeeded`                | No payment is recorded. Autopay charges that Stripe says are paid are reported to the admins by the daily job.                                        |
| `invoice.payment_failed`                   | An autopay bank payment that fails stays pending until the daily job asks Stripe the next day.                                                        |
| `checkout.session.completed`               | A one-time bank payment is only marked pending if the tenant returns to the success page, so it may not lower what can be paid or hold off late fees. |
| `checkout.session.async_payment_succeeded` | Nothing today beyond keeping the start day when the completion event was missed; subscribe so that stays true.                                        |
| `checkout.session.async_payment_failed`    | A one-time bank payment that fails stays pending, and nobody is told, until the daily job asks Stripe after 7 days. Late fees are held off meanwhile. |

To check an endpoint, open it in the Stripe dashboard (Developers, Webhooks) and compare its events
with this list. If a payment is missing from the app, resend its `invoice.payment_succeeded` event
from the same page; an event delivered twice is recorded once.

Stripe only resends recent events. If an autopay payment is too old for that, record it on the lease
by hand, then on its document in `leases/{id}/autopay_charges` set `state` to `succeeded` and
`recordedAt` to an ISO date string. Both are needed. Until then the daily job keeps reporting it,
counts the money as on its way and charges the lease no late fees.

## What Stripe charges

The admin finances page shows income before and after Stripe's own fees. The app asks Stripe for the
fee of each payment right after recording it, and the daily billing job asks again for any that are
missing, up to 100 a run. The first runs after this feature ships fill in past payments the same way.

- A standard secret key can read what this needs. A **restricted key** needs read access to
  **Invoices**, **Charges** and **Balance transactions**. Without it payments are still recorded, but
  the daily job emails the admins a warning and the page says how many payments' fees are not known.
- Fees are stored with the payment, so opening the page never calls Stripe. A payment that is not in
  the current Stripe account (for example from before the account was split or went live) is not
  asked for again, and its fee stays unknown.
- Only the fee Stripe takes out of each payment is counted. Charges it bills separately, such as
  Invoicing fees (the app makes an invoice for every payment), are not part of a payment and are not
  subtracted from net. See the balance report in the Stripe dashboard for those.
- Refunds and disputes made in the Stripe dashboard are not known to the app. Neither balances nor
  the finances page take them into account.

## What the app enforces at startup

`src/lib/server/stripeKeyGuard.ts` looks only at the key prefix and the Firebase project id:

- A live key (`sk_live_`, `rk_live_`) with the dev project or any `demo-*` project: the server fails to
  start with a clear message. The key is never printed.
- A test key in production: the server starts and logs a warning, so the production deploy does not
  break while the account is still in test mode.

## Create a separate Stripe sandbox for dev

Until now dev and production shared one test account, so dev and production payments mixed.

1. In the Stripe dashboard, create a new sandbox account (Account menu, then Create sandbox).
2. In the sandbox, create a secret or restricted key; add it as `STRIPE_API_KEY` in the `develop`
   GitHub environment.
3. Add a webhook endpoint for the dev URL above, with every event in [Webhook events](#webhook-events);
   add its signing secret as `STRIPE_ENDPOINT_SECRET` in the `develop` environment.
4. Turn on **ACH Direct Debit** (Settings, Payment methods) so tenants can save a bank account for
   autopay. Cards work without any setting.
5. Customers are per Stripe account. Dev users need `stripeID` values (`cus_...`) created in the
   sandbox; production users' ids from the old shared test account do not exist there.

## Activate the account for live mode

Production payments are test payments until the Stripe account is activated (business details and
bank account in the dashboard). Then:

1. Create a live-mode key and a live-mode webhook endpoint for the production domain, with every
   event in [Webhook events](#webhook-events).
2. Replace `STRIPE_API_KEY` and `STRIPE_ENDPOINT_SECRET` in the `production` GitHub environment, then
   redeploy. The startup warning stops once the key is live.
3. Customer ids created in test mode do not exist in live mode. Create live customers and replace
   each user's `stripeID` in Firestore before anyone pays.
4. Turn on **ACH Direct Debit** in the live account.
5. Make one small real payment and confirm it appears in `payment_history`.

## Autopay

Tenants turn on autopay on `/payment`. Saving the payment method is a Stripe Checkout session in
setup mode (card or `us_bank_account`); card and bank details never reach the app. The daily
billing job then charges enrolled tenants with an off-session invoice that carries the same metadata
as a Checkout payment, so the webhook records it the same way.

Two dashboard settings are needed in each account (dev sandbox and live), and nothing else:

- **ACH Direct Debit** turned on. Without it, setup offers cards only.
- The webhook endpoint subscribed to every event in [Webhook events](#webhook-events).

In test mode, use card `4242 4242 4242 4242` (works), `4000 0000 0000 0341` (saves, then declines)
and the test bank account Stripe offers in the setup page.
