# rent-payments Specification

## Purpose
Tenants pay rent online through Stripe Checkout, and a webhook records each payment against the property's monthly balance.

## Requirements

### Requirement: Start a payment
The system SHALL create a Stripe Checkout session for a tenant-specified amount and payment method (`card` or `bank`) against one of the tenant's leases via `POST /api/stripe/create-checkout-session/payment`, splitting the amount, in order, into late fees owed, then unpaid deposit, then rent. The session SHALL offer only the chosen method and add that method's transaction fee on top of the amount.

#### Scenario: Valid amount
- **WHEN** a signed-in tenant supplies a `leaseId` for a lease they are on, a method, and a numeric amount within what can be paid on that lease now
- **THEN** a session is created for their Stripe customer with a "Late Fee", "Security Deposit" and "Rent" line for each part of the split that is greater than 0, and a "Transaction Fee" line for the method
- **AND** the invoice metadata carries the `leaseID`, the `propertyID`, the payment method, and the rent, deposit, late fee and transaction fee amounts in cents
- **AND** the response contains the Checkout URL

#### Scenario: Card
- **WHEN** the method is `card` and the amount is $964.52
- **THEN** the "Transaction Fee" line is 3% of the amount, rounded to the cent ($28.94)
- **AND** the session accepts only cards, including Apple Pay and Google Pay, and does not offer a bank account, Cash App Pay or any other method

#### Scenario: Bank account
- **WHEN** the method is `bank` and the amount is $964.52
- **THEN** the "Transaction Fee" line is $5.00, whatever the amount
- **AND** the session accepts only a US bank account (ACH Direct Debit), which the tenant can connect by instant bank login or microdeposits

#### Scenario: Missing or unknown method
- **WHEN** the method is missing or is not `card` or `bank`
- **THEN** the response is 400 and no Stripe session is created

#### Scenario: Split across parts
- **WHEN** a lease owes a $75.00 late fee, $500.00 of deposit and $1,500.00 of rent and the tenant pays $600.00 by card
- **THEN** the session has a $75.00 "Late Fee" line, a $500.00 "Security Deposit" line, a $25.00 "Rent" line and an $18.00 "Transaction Fee" line

#### Scenario: Rent only
- **WHEN** a lease owes only rent
- **THEN** the session has only the "Rent" and "Transaction Fee" lines

#### Scenario: Not the tenant's lease
- **WHEN** the `leaseId` is missing, unknown, or names a lease the tenant is not on
- **THEN** the response is 403 and no Stripe session is created

#### Scenario: Invalid amount
- **WHEN** the amount is missing or not a number
- **THEN** the response is 400

#### Scenario: Amount above the balance
- **WHEN** the amount is greater than the lease's total owed minus the payments already on their way for it
- **THEN** the response is 400 and no Stripe session is created

#### Scenario: Fractional cents
- **WHEN** the amount has more than two decimal places or is not greater than 0
- **THEN** the response is 400 and no Stripe session is created

#### Scenario: Return pages
- **WHEN** a session is created
- **THEN** its success URL is `/payment/success` (marked as a bank payment for the bank method) and its cancel URL is the loading page `/back-to-payment.html`

### Requirement: Client-side amount limits
The system SHALL reject amounts that are not greater than 0, exceed the amount that can be paid now (the displayed balance minus payments already on their way), or are not multiples of 0.01, and SHALL require a payment method to be chosen.

#### Scenario: Over balance
- **WHEN** the tenant enters more than the amount that can be paid now
- **THEN** the message is shown under the amount field with an error outline, the dialog stays open and no request is sent

#### Scenario: Method choice with fees
- **WHEN** the tenant opens "Make a Payment" and enters an amount
- **THEN** the dialog offers "Card" with its fee (3% of that amount) and "Bank account" with its $5.00 fee, and continues to Stripe with the chosen method

### Requirement: Manage payment methods
The system SHALL send a tenant to the Stripe billing portal via `GET /api/stripe/create-customer-portal`.

#### Scenario: Portal
- **WHEN** the user has a `stripeID`
- **THEN** a portal session is created with the loading page `/back-to-payment.html` as its return URL and its URL returned

#### Scenario: No Stripe customer
- **WHEN** the user has no `stripeID`
- **THEN** the response is 400

### Requirement: Record payments
The system SHALL verify the Stripe signature on `POST /api/stripe/webhook` and, on `invoice.payment_succeeded`, apply the amount paid (excluding the transaction fee) to the lease in order: late fees owed, oldest first, then unpaid deposit, then rent, oldest month first. Rent and the transaction fee are recorded in `leases/{id}/payment_history/{year}` under the month name; deposit and late-fee payments are recorded on the lease separately from rent. Dates use the business time zone (America/Indiana/Indianapolis).

#### Scenario: First payment of the month
- **WHEN** no entry exists for the month
- **THEN** `remainingBalance` is set to that month's (prorated) rent minus the amount and the transaction `{date, amount, fee}` is appended

#### Scenario: Later payment in the month
- **WHEN** the month entry exists
- **THEN** `remainingBalance` is set to that month's (prorated) rent minus everything recorded against it and the transaction is appended

#### Scenario: Payment covers carried-over months
- **WHEN** the rent part exceeds the oldest unpaid month's remainder
- **THEN** it is applied to the oldest unpaid months of the lease first, each affected month gets its own transaction and `remainingBalance`, and the fee is recorded on the first transaction of the payment
- **AND** all reads and writes for the payment, including the record that the invoice was handled, happen in one transaction, so a failure leaves nothing recorded

#### Scenario: Late fee and deposit parts
- **WHEN** an invoice for $600.00 (excluding the fee) is paid on a lease owing a $75.00 late fee, $500.00 of deposit and rent
- **THEN** $75.00 is recorded against the late fee, $500.00 as deposit paid, and $25.00 against the oldest unpaid rent month

#### Scenario: Owed amounts changed after checkout
- **WHEN** the late fee in a checkout was waived before its invoice is recorded
- **THEN** the amount goes to the deposit and rent in the same order, and nothing is lost

#### Scenario: Invoice from before this change
- **WHEN** an invoice carries rent and fee amounts but no deposit or late fee amounts
- **THEN** the whole amount is applied to rent, oldest month first

#### Scenario: Month near midnight
- **WHEN** an invoice is created at 23:30 on the last day of a month in the business time zone
- **THEN** the payment is recorded under that month, not the next one

#### Scenario: Invoice without a lease
- **WHEN** an invoice created before leases existed carries a `propertyID` but no `leaseID`
- **THEN** it is recorded against the current lease at that property that the paying Stripe customer is on
- **AND** when there is none, it is logged as an error naming the invoice, customer and amounts, and acknowledged with 200

#### Scenario: Write fails
- **WHEN** a Firestore write fails while recording a payment
- **THEN** the response is 500 so Stripe retries the event

#### Scenario: Redelivered invoice
- **WHEN** an `invoice.payment_succeeded` event arrives for an invoice that was already recorded against the lease
- **THEN** it is acknowledged with 200 and nothing is recorded again

#### Scenario: Bad signature
- **WHEN** the signature is missing or fails verification
- **THEN** the response is 400

#### Scenario: Unrelated event
- **WHEN** any other event type arrives
- **THEN** it is logged and acknowledged with 200

#### Scenario: Unknown property
- **WHEN** the invoice names a lease that does not exist
- **THEN** it is logged as an error naming the invoice, customer and amounts, nothing is recorded, and the response is 500 so the failed delivery shows in Stripe and is retried

### Requirement: Real balance and due date
The system SHALL show the tenant, for each of their leases that is current or owes money, the total owed (late fees owed, plus unpaid deposit, plus prorated rent for every month whose payable day, 7 days before its due date, has come, up to the lease's end month, minus credit), how much of it is rent, deposit and late fees, any credit, and the earliest due date among what is owed, and the server SHALL reject amounts above the total.

#### Scenario: No payments yet
- **WHEN** a tenant's lease has rent 1000, started on the 1st of this month, has no payments, and the 1st of next month is more than 7 days away
- **THEN** `/payment` shows a balance of $1,000.00 for that lease due on the 1st of this month

#### Scenario: Mid-month start
- **WHEN** a lease with rent 1500 starts 2026-10-15 and today is 2026-10-16 with nothing paid
- **THEN** `/payment` shows a balance of $822.58 due on 2026-10-15

#### Scenario: Partial payment
- **WHEN** the tenant has paid $400 this month on that lease
- **THEN** `/payment` shows a balance of $600.00 for it

#### Scenario: Unpaid past months carry over
- **WHEN** the lease started on the 1st two months before the current month and nothing has been paid
- **THEN** the balance is three times the rent, across year boundaries

#### Scenario: No move-in month
- **WHEN** a lease was migrated from tenant links that had no move-in month
- **THEN** rent counts from the lease's start month, the month the migration ran, as it did before the migration

#### Scenario: Ended lease
- **WHEN** a lease with rent 1000 ended on the last day of last month, its final two months are unpaid and the tenant has a new current lease
- **THEN** `/payment` lists the ended lease with $2,000.00 owed and the current lease with its own balance, and the tenant chooses which to pay

#### Scenario: Upcoming lease
- **WHEN** the tenant's only lease starts more than 7 days from today and has no deposit
- **THEN** nothing is owed yet

#### Scenario: Next month payable a week early
- **WHEN** today is 2026-10-25 and a current lease with rent 1000 has paid October
- **THEN** `/payment` shows $1,000.00 owed for November, due on 2026-11-01

#### Scenario: Upcoming lease with a deposit
- **WHEN** the tenant's only lease starts next month with a $1,000.00 deposit due on its start date
- **THEN** `/payment` lists it with $1,000.00 owed, all of it deposit, due on the start date

#### Scenario: Breakdown
- **WHEN** a lease owes $1,500.00 rent, $500.00 deposit and a $75.00 late fee
- **THEN** `/payment` shows $2,075.00 owed, split into rent $1,500.00, deposit $500.00 and late fees $75.00

#### Scenario: Shared lease
- **WHEN** two tenants are on the same lease and one pays $500
- **THEN** both see the lease's balance reduced by $500

#### Scenario: Paid in full
- **WHEN** nothing is owed on any lease
- **THEN** `/payment` shows that there is nothing to pay and no amount can be submitted

#### Scenario: Overpayment
- **WHEN** a request amount exceeds the lease's total owed
- **THEN** the server responds 400

### Requirement: Payment confirmation page
The system SHALL show tenants a confirmation page at `/payment/success` after Stripe Checkout completes.

#### Scenario: Return from Stripe
- **WHEN** a tenant returns from a completed card Checkout
- **THEN** `/payment/success` explains that the payment was received and may take a moment to appear, with a link back to `/payment`

#### Scenario: Return from a bank payment
- **WHEN** a tenant returns from a completed bank Checkout
- **THEN** `/payment/success` explains that bank payments take a few business days to complete, that it shows as processing on `/payment` until then, and links back to `/payment`

### Requirement: Stripe key-mode safety
The system SHALL refuse to start with a live Stripe key outside production and SHALL warn, without stopping, when production uses a test key.

#### Scenario: Live key outside production
- **WHEN** the server starts in an environment other than production with a key beginning `sk_live_` or `rk_live_`
- **THEN** startup fails with a message that names the problem and does not print the key

#### Scenario: Test key in production
- **WHEN** the server starts in production with a test key
- **THEN** it starts and logs a warning that payments are test payments

### Requirement: Record who paid online and how
The system SHALL store with every online payment it records the tenant who paid and whether it was a card payment, a bank payment or autopay by card or bank. An online payment SHALL still be recorded when the payer or method cannot be determined.

#### Scenario: Card payment on a shared lease
- **WHEN** one of two tenants on a lease pays by card
- **THEN** the recorded payment names that tenant and the card method

#### Scenario: Autopay
- **WHEN** an autopay charge to a tenant's bank account is recorded
- **THEN** the payment names that tenant and shows as autopay by bank account

#### Scenario: Checkout started before this change
- **WHEN** an invoice carries no payer
- **THEN** the payer is the tenant whose Stripe customer paid it, or left empty when there is none, and the payment is recorded either way

#### Scenario: Two identical payments
- **WHEN** two different invoices with the same amount and the same time are recorded on a lease
- **THEN** both are kept as separate payments

### Requirement: Loading page on the way back from Stripe
The system SHALL send a tenant who leaves a Stripe page with its Back link to a static page that needs no app server, so they see that the payment page is loading even when the server has to start first.

#### Scenario: Server is slow to answer
- **WHEN** a tenant follows Stripe's Back link and `/payment` has not answered yet
- **THEN** the page shows "Loading your payments…" and a link to `/payment`
- **AND** `/payment` replaces it as soon as it answers, without a click

## Known Gaps
- Auto-pay is referenced in copy but has no implementation here.
- Two checkouts started before the first webhook lands can together exceed the balance.
- Production runs with a Stripe test-mode key until the account is activated for live payments; the key-mode guard only warns there.
