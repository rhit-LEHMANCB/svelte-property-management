## 1. Autopay attempts

- [x] 1.1 Keep an unfinished charge's due date and attempts when a late fee is added
- [x] 1.2 Reword the give-up email
- [x] 1.3 Unit and handler tests

## 2. Reporting

- [x] 2.1 Warn about autopay invoices paid at Stripe but not recorded
- [x] 2.2 Log warnings, count them in the response and email problems to the admins
- [x] 2.3 Handler and template tests

## 3. Docs

- [x] 3.1 List every webhook event in `docs/stripe-setup.md`
- [x] 3.2 Update the README's autopay and daily job sections

## 4. Crashed runs

- [x] 4.1 Settle charges left by a crashed run before late fees and new charges, on the same day too
- [x] 4.2 Charge nothing on a lease whose crashed charge cannot be checked
- [x] 4.3 Close unpaid crashed charges that nothing continues
- [x] 4.4 Correct the recovery steps for payments too old to resend
