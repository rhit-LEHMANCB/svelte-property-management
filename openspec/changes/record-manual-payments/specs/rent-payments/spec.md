# Spec Delta

## ADDED Requirements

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
