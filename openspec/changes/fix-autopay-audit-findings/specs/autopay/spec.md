## MODIFIED Requirements

### Requirement: Pending and settled state
The system SHALL track each autopay charge as pending, succeeded or failed on its charge record.

#### Scenario: Card success
- **WHEN** the invoice is paid at once
- **THEN** the charge is marked succeeded when the webhook records it

#### Scenario: ACH in progress
- **WHEN** the invoice payment is still processing
- **THEN** the charge is marked pending until `invoice.payment_succeeded` or `invoice.payment_failed` arrives

#### Scenario: Pending ACH fails
- **WHEN** `invoice.payment_failed` arrives for a pending autopay charge
- **THEN** the charge is marked failed, the tenant is emailed, and the failure counts as an attempt for retries

#### Scenario: Paid but not recorded
- **WHEN** a day or more after an autopay charge Stripe says its invoice is paid but no event has recorded the payment
- **THEN** the daily job adds a warning naming the lease and invoice to its summary and does not charge the money again

### Requirement: Failures and retries
The system SHALL handle a failed autopay charge by trying the next enrolled tenant, retrying on later days and emailing the tenant.

#### Scenario: Card declined
- **WHEN** a charge fails at once
- **THEN** the open invoice is voided, the charge is marked failed, the tenant is emailed that the charge failed and when it will retry, and the next enrolled tenant is tried in the same run

#### Scenario: Retries
- **WHEN** a charge failed on its due date
- **THEN** each of the next 3 daily runs retries it (attempts 2 to 4) while money is still owed, and the tenant is emailed on each failed retry

#### Scenario: Giving up
- **WHEN** the fourth attempt fails
- **THEN** the tenant is emailed that autopay has stopped for this payment and they must pay on `/payment`, no more attempts are made for that due date, and autopay stays on for later due dates

#### Scenario: Late fee after a failed charge
- **WHEN** a late fee is charged on a lease while a tenant's charge for the rent or deposit due before it has failed or given up
- **THEN** the fee does not start new attempts for that tenant: remaining retries include the fee, a charge that gave up is not tried again, and the next rent or deposit due date charges everything overdue

#### Scenario: Paid by hand meanwhile
- **WHEN** the balance is cleared between attempts
- **THEN** no retry is made

#### Scenario: Email problems
- **WHEN** a failure email cannot be sent
- **THEN** it is retried on the next run with the existing claim pattern and the charging is unaffected
