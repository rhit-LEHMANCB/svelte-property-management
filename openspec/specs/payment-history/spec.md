# payment-history Specification

## Purpose
Shows admins and tenants every payment recorded on a lease, however it was made, so both sides can see what was paid, when, by whom and what it covered.

## Requirements

### Requirement: Admin payment history
The system SHALL give admins a Payments page for each lease that lists all its recorded payments, newest first by payment date, each with its date, method, amount without the transaction fee, any transaction fee, what it covered and who paid if known, and shows what the lease owes. Manual payments also show the check number, private note, who recorded them and when, and a "Void" action until they are voided.

#### Scenario: Mixed payments
- **WHEN** a lease has a card payment, an autopay payment and a check
- **THEN** all three are listed, newest first, and only the check can be voided

#### Scenario: One payment covering several things
- **WHEN** a payment covered a late fee and two rent months
- **THEN** it is one entry with its total amount that lists the three parts

#### Scenario: No payments
- **WHEN** nothing has been recorded
- **THEN** the page says there are no payments yet and still offers "Record payment"

#### Scenario: Wrong property or unknown lease
- **WHEN** the lease does not exist or belongs to another property
- **THEN** the page responds 404

### Requirement: Tenant payment history
The system SHALL show a tenant on `/payment` the payments of every lease they are on, ended ones included, newest first, each with its date, method, amount, any transaction fee, what it covered, who paid if known, and, for a voided payment, that it is void, when and why. The 10 newest per lease are shown first, with a control to show the rest.

#### Scenario: Cash receipt
- **WHEN** an admin records $1,500.00 cash from Alex on a lease Alex shares with Sam
- **THEN** Alex and Sam both see it on `/payment` as cash paid by Alex

#### Scenario: More than ten
- **WHEN** a lease has 14 payments
- **THEN** the newest 10 are listed and "Show all 14 payments" shows the others

#### Scenario: No payments
- **WHEN** a lease has no payments
- **THEN** the history says there are no payments yet

#### Scenario: Stripe portal
- **WHEN** a tenant opens `/payment`
- **THEN** the link to the Stripe portal for saved payment methods is still there

### Requirement: What tenants never see
The system SHALL NOT send a tenant the private note, the check number, which admin recorded or voided a payment, or any payment of a lease they are not on.

#### Scenario: Private details
- **WHEN** a tenant loads `/payment` for a lease with a check that has a number and a note
- **THEN** neither is anywhere in the response

#### Scenario: Former tenant
- **WHEN** a tenant was removed from a lease
- **THEN** its history is not shown to them, and the remaining tenants still see that person's name on payments they made

### Requirement: Older payments in the history
The system SHALL list payments recorded before payer and method were stored using what is known: the method shows as "Online" with no payer, and the parts of one payment are shown as one entry. Amounts with no recorded date are listed last as "Date not recorded".

#### Scenario: Older card payment
- **WHEN** a payment recorded before this change covered the deposit and rent
- **THEN** it is one "Online" entry with both parts and no payer

#### Scenario: No date
- **WHEN** a month's payment was carried over without a date
- **THEN** it is listed last as "Date not recorded" with its amount

### Requirement: Payer names in the history
The system SHALL show the payer by their current name in the app, and as "A former tenant" when their account no longer exists.

#### Scenario: Deleted account
- **WHEN** a tenant who made a payment has their account deleted
- **THEN** the payment is still listed, paid by "A former tenant"
