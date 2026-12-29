# manual-payments Specification

## Purpose
Lets an admin record rent, deposit and late-fee money received outside the app, such as a check or cash, so that what a lease owes matches what was really paid, and lets them void a payment that was wrong or did not clear.

## Requirements

### Requirement: Record a manual payment
The system SHALL let an admin record a payment received outside the app on any lease, whatever its status, with an amount, the date received, a method and what it pays for, and optionally which tenant paid and a private note. No transaction fee is added. Afterwards the balance, reminders, late fees and autopay treat the money as paid.

#### Scenario: Check for the full rent
- **WHEN** a lease owes $1,500.00 rent and an admin records a $1,500.00 check
- **THEN** the lease owes $0.00 and the payment is in its history

#### Scenario: Autopay after a check
- **WHEN** a tenant has autopay on and a check covering everything due is recorded before the daily run
- **THEN** that run does not charge the tenant

#### Scenario: Ended lease
- **WHEN** an ended lease owes $400.00 and an admin records $400.00 cash
- **THEN** it owes $0.00

#### Scenario: Failure while saving
- **WHEN** saving the payment fails
- **THEN** nothing is recorded and the admin sees an error with the form still filled in

### Requirement: Manual payment methods
The system SHALL accept the methods check, with an optional check number of up to 20 characters; cash; and other, which requires a description of up to 60 characters.

#### Scenario: Check number
- **WHEN** an admin records a check with number 1042
- **THEN** admins see "Check #1042" in the history

#### Scenario: Other without a description
- **WHEN** an admin chooses other and leaves the description blank
- **THEN** nothing is saved and the form shows the error next to that field

### Requirement: Manual payment validation
The system SHALL refuse a manual payment, showing the error next to the field, unless its amount is greater than 0 and at most $999,999.99 with at most two decimals, its date received is a real calendar day no later than today and no earlier than one year before the lease starts, its payer (if any) is a tenant on the lease, and its note is at most 500 characters.

#### Scenario: Future date
- **WHEN** the date received is tomorrow in the business time zone
- **THEN** nothing is saved and the form says the date cannot be in the future

#### Scenario: Bad amount
- **WHEN** the amount is 0, negative or 10.005
- **THEN** nothing is saved and the form shows the error under the amount

#### Scenario: Payer not on the lease
- **WHEN** a request names a payer who is not on the lease
- **THEN** the response is 400 and nothing is saved

### Requirement: What a manual payment pays for
The system SHALL by default split a manual payment in the order used for online payments (late fees owed, then unpaid deposit, then rent, oldest first), and SHALL let the admin instead apply it to only rent, only the deposit or only late fees. A payment only for the deposit or late fees SHALL NOT exceed what is owed for that part.

#### Scenario: Automatic
- **WHEN** a lease owes a $75.00 late fee, $500.00 deposit and $1,500.00 rent and $600.00 is recorded with the automatic split
- **THEN** $75.00 goes to the late fee, $500.00 to the deposit and $25.00 to rent

#### Scenario: Rent only
- **WHEN** a lease owes a $75.00 late fee and $1,500.00 rent and $1,500.00 is recorded for rent only
- **THEN** the rent is paid and $75.00 is still owed

#### Scenario: Too much for the deposit
- **WHEN** $500.00 of deposit is owed and $600.00 is recorded for the deposit only
- **THEN** nothing is saved and the form says at most $500.00 is owed for the deposit

### Requirement: Manual overpayment becomes credit
The system SHALL accept an automatic or rent-only manual payment larger than what is owed and keep the extra as credit on the lease, and SHALL tell the admin how much will become credit before saving.

#### Scenario: Paying ahead
- **WHEN** a lease owes $1,500.00 rent and $3,000.00 is entered
- **THEN** the form says $1,500.00 will become credit, and after saving the lease owes $0.00 with $1,500.00 of credit

### Requirement: Preview before saving
The system SHALL show the admin, before saving, how the entered payment will be split, and SHALL save only the split that was shown. If what is owed changed in between, nothing is saved and the new split is shown for review.

#### Scenario: Split shown
- **WHEN** the admin has entered a valid amount and date
- **THEN** the form lists the amount going to each late fee, the deposit, each rent month and credit

#### Scenario: Balance changed meanwhile
- **WHEN** an online payment is recorded on the lease after the split was shown and before the admin saves
- **THEN** the response is 409, nothing is saved, and the form shows the new split with a note that what is owed has changed

### Requirement: Warn about money already on its way
The system SHALL warn the admin, with the amount, when a bank or autopay payment is still processing on the lease, and SHALL still let them record the manual payment.

#### Scenario: Bank payment processing
- **WHEN** a $1,500.00 bank payment is processing on a lease and the admin opens the form
- **THEN** the form says $1,500.00 is already being processed and that money beyond what is owed becomes credit, and the payment can be saved

### Requirement: Date received decides lateness
The system SHALL treat rent paid by a manual payment as paid on the date received, not the date it was recorded.

#### Scenario: Recorded after the grace period but before the fee
- **WHEN** rent due on the 1st with 5 grace days was paid in full by a check received on the 4th, recorded before the daily job has charged a fee
- **THEN** no late fee is charged for that month

#### Scenario: Received after the grace period
- **WHEN** the same check was received on the 9th
- **THEN** the late fee applies as usual

### Requirement: Offer to waive a late fee paid on time
The system SHALL offer, ticked by default, to waive a charged late fee that still has an unpaid part when the payment being recorded means that month's rent was paid in full by the end of its grace period. A fee waived this way takes none of the payment. When the box is unticked the fee stays owed and is split as usual. A payment that goes entirely to other months offers no waiver; the admin can still use the "Waive" action.

#### Scenario: Check received on time, recorded late
- **WHEN** rent of $1,500.00 was due on the 1st with 5 grace days, a $75.00 fee was charged on the 7th, and on the 10th the admin records $1,500.00 received on the 4th with the box ticked
- **THEN** the fee is waived, the rent is paid and nothing is owed

#### Scenario: Box unticked
- **WHEN** the admin unticks the box for the same payment with the automatic split
- **THEN** $75.00 goes to the late fee and $75.00 of rent is still owed

#### Scenario: Not enough to be on time
- **WHEN** the payment received on the 4th is only $1,000.00 and nothing else was paid
- **THEN** no waiver is offered

#### Scenario: Month already paid late by other money
- **WHEN** November's rent was paid online on the 7th, its late fee was charged, and on the 10th the admin records a $1,500.00 check received on the 4th
- **THEN** the waiver is offered and the check becomes credit

#### Scenario: Money needed by a later month
- **WHEN** the same check is recorded on December 2nd, when December's rent is owed
- **THEN** it pays December's rent and no waiver is offered

### Requirement: A manual payment is recorded once
The system SHALL record a manual payment once however many times the same submission arrives.

#### Scenario: Double click or retry
- **WHEN** the same form submission reaches the server twice
- **THEN** one payment is recorded, one set of receipts is sent and both responses report success

### Requirement: Void a manual payment
The system SHALL let an admin void a manual payment once, with a reason of up to 500 characters. A voided payment no longer counts toward rent, the deposit, late fees or credit, and stays in the history marked void. Online payments cannot be voided.

#### Scenario: Bounced check
- **WHEN** an admin voids the $1,500.00 check that paid November's rent with the reason "Check returned"
- **THEN** November's $1,500.00 is owed again, with its original due date, and the history shows the payment as void with the date and reason

#### Scenario: Prorated month
- **WHEN** the only payment on a prorated month charged $822.58 is voided
- **THEN** exactly $822.58 is owed for that month again and no credit appears

#### Scenario: Other payments kept
- **WHEN** a month was paid partly online and partly by a manual payment that is voided
- **THEN** the online payment still counts

#### Scenario: No reason
- **WHEN** the reason is blank
- **THEN** nothing changes and the form shows the error next to the field

#### Scenario: Already void
- **WHEN** a payment that is already void is voided again
- **THEN** the response is 409 and nothing changes

### Requirement: Voiding restores a fee waived with the payment
The system SHALL make a late fee owed again when the payment whose recording waived it is voided. A fee an admin waived separately SHALL stay waived, also when it had first been waived with the payment.

#### Scenario: Fee waived with the payment
- **WHEN** a payment that waived November's $75.00 fee is voided
- **THEN** November's rent and the $75.00 fee are owed again

#### Scenario: Fee waived separately
- **WHEN** November's fee was waived with the "Waive" action and a payment is later voided
- **THEN** the fee stays waived

### Requirement: Voiding a deposit payment
The system SHALL reduce the deposit paid and held by a voided payment's deposit part. When the deposit was already settled, the settlement no longer matches and the deposit SHALL NOT show as settled.

#### Scenario: Deposit owed again
- **WHEN** a $500.00 check for the deposit is voided
- **THEN** $500.00 of deposit is owed again and is no longer held

#### Scenario: After settlement
- **WHEN** $1,000.00 of deposit was paid by two $500.00 checks and settled, and one check is voided
- **THEN** the lease shows "Deposit to settle" again

### Requirement: Manual payment emails
The system SHALL email every tenant on the lease, from "Lehman Family LLC", when a manual payment is recorded or voided, unless the admin unticks the email option, which is ticked by default. A receipt names the address, amount, method, date received, what it covered, who paid if known, and the balance; a void notice names the payment, the reason and the balance.

#### Scenario: Receipt
- **WHEN** an admin records a $1,500.00 check on a lease with two tenants and leaves the email option ticked
- **THEN** each tenant gets one receipt, which does not contain the check number, the private note or the admin's name

#### Scenario: Opted out
- **WHEN** the admin unticks the option
- **THEN** the payment is recorded or voided and no email is sent

#### Scenario: Email fails
- **WHEN** the payment is saved but a tenant's email cannot be sent
- **THEN** the payment stays recorded and the admin is told which tenant was not emailed

### Requirement: Manual payment access
The system SHALL let only admins preview, record or void a manual payment.

#### Scenario: Tenant
- **WHEN** a signed-in tenant calls any of these endpoints, even for their own lease
- **THEN** the response is 401 and nothing changes

#### Scenario: Not signed in
- **WHEN** a request has no session
- **THEN** the response is 401

#### Scenario: Unknown lease or payment
- **WHEN** an admin names a lease or payment that does not exist
- **THEN** the response is 404

#### Scenario: Direct database access
- **WHEN** any client reads or writes the records directly in Firestore
- **THEN** access is denied

### Requirement: Where admins record payments
The system SHALL show a "Record payment" button and a "Payments" link on every lease in a property's Leases tab, and the "Record payment" button on the lease's Payments page.

#### Scenario: From the Leases tab
- **WHEN** an admin records a payment from the Leases tab
- **THEN** a confirmation is shown and that lease's balance updates without leaving the tab
