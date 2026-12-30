# stripe-fees Specification

## Purpose
Finds and keeps what Stripe actually charged for each online payment, so reports can show what the business kept rather than only what tenants paid.

## Requirements

### Requirement: Stripe fee stored per payment
The system SHALL store, for each recorded online payment, the fee Stripe actually charged for it, in cents, as Stripe reports it. This applies to card, bank and autopay payments. Charges Stripe bills separately from a payment, such as invoicing fees, are not part of it, and the finances page SHALL say so.

#### Scenario: Card payment
- **WHEN** a card payment is recorded and Stripe reports a fee of $30.17
- **THEN** 3017 cents is stored with that payment

#### Scenario: Paid without a charge
- **WHEN** a recorded invoice was marked paid in Stripe without a charge
- **THEN** its fee is stored as 0

### Requirement: Fee lookup never affects recording
The system SHALL look up the fee only after the payment is recorded, and a failed lookup SHALL NOT change the payment or the answer given to Stripe.

#### Scenario: Stripe unavailable
- **WHEN** a payment is recorded and the fee lookup fails
- **THEN** the payment stays recorded, Stripe gets a success answer, and the fee is left to be filled in later

#### Scenario: Redelivered event
- **WHEN** Stripe delivers the event for an already recorded payment again
- **THEN** the payment is not recorded twice and a known fee is unchanged

### Requirement: Missing fees are filled in
The system SHALL look up the fee of recorded online payments that have none, past ones included, in each daily run, and SHALL stop asking for a payment that Stripe says does not exist.

#### Scenario: Past payments
- **WHEN** the daily job first runs after this ships and 12 past payments have no fee
- **THEN** their fees are looked up and stored

#### Scenario: Not available from Stripe yet
- **WHEN** Stripe has the payment but no fee for it yet
- **THEN** the fee stays unknown and is looked up again on the next run

#### Scenario: Unknown to Stripe
- **WHEN** Stripe says the payment's invoice does not exist
- **THEN** its fee is marked unavailable, it is not asked for again, and reports count it as unknown

### Requirement: Stripe fees stay private
The system SHALL NOT show or send what Stripe charged to tenants.

#### Scenario: Tenant payment history
- **WHEN** a tenant loads `/payment`
- **THEN** no Stripe fee is anywhere in the response
