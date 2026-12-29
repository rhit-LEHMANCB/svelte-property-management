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

#### Scenario: Crashed run
- **WHEN** a run died while paying an autopay invoice and Stripe says it is processing or paid
- **THEN** the next run, on the same day or later, marks the charge pending or succeeded before it charges late fees or anyone else, whether or not the tenant still has autopay on

#### Scenario: Crashed run, Stripe unavailable
- **WHEN** Stripe cannot say how a crashed charge ended
- **THEN** the run charges nobody and no late fee on that lease, and reports an error so that it is retried

#### Scenario: Crashed run, not paid
- **WHEN** a crashed charge was not paid
- **THEN** late fees apply as usual, and the charge is continued by its next attempt or, if there is none, its invoice is voided and it is marked failed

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

#### Scenario: Late fee after a charge
- **WHEN** a late fee is charged on a lease while rent or a deposit is still owed
- **THEN** the fee does not count as a new due date for autopay: remaining retries include it, a tenant whose charge gave up or whose amount was already charged is not charged again, and the next rent or deposit due date charges what is then overdue

#### Scenario: Only a late fee owed
- **WHEN** a late fee is the only thing owed
- **THEN** autopay charges it, with its own attempts

#### Scenario: Paid by hand meanwhile
- **WHEN** the balance is cleared between attempts
- **THEN** no retry is made

#### Scenario: Email problems
- **WHEN** a failure email cannot be sent
- **THEN** it is retried on the next run with the existing claim pattern and the charging is unaffected

### Requirement: Late fees and autopay
The system SHALL NOT charge a late fee on a lease while an autopay charge for it is pending, or paid at Stripe and not recorded yet.

#### Scenario: Pending ACH
- **WHEN** an ACH autopay charge is pending when the grace period ends
- **THEN** the daily job charges no late fee on the lease that run

#### Scenario: Paid but its event was lost
- **WHEN** an autopay charge was paid but no event has recorded it when the grace period ends
- **THEN** the daily job charges no late fee on the lease that run

#### Scenario: Pending charge fails
- **WHEN** the pending charge later fails
- **THEN** the usual late-fee rules apply from the next run, using the payments actually recorded

#### Scenario: Charge settles
- **WHEN** the pending charge settles and is recorded
- **THEN** the month is paid on time and no late fee is charged
