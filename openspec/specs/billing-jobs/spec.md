# billing-jobs Specification

## Purpose
A daily billing job charges late fees and emails tenants late-fee notices and due-date reminders, so that what tenants owe and are told follows the calendar without anyone acting.

## Requirements

### Requirement: Daily run
The system SHALL run the billing job once a day at 6:00 America/Indiana/Indianapolis, triggered by Google Cloud Scheduler calling `POST /api/jobs/daily` in each environment. The route SHALL accept a request bearing the environment's job secret, or a signed-in admin, and SHALL refuse every other caller.

#### Scenario: Scheduler with the secret
- **WHEN** Cloud Scheduler calls the route with `Authorization: Bearer` and the correct secret
- **THEN** the job runs and the response summarizes what it did

#### Scenario: Admin runs it on demand
- **WHEN** a signed-in admin calls the route
- **THEN** the job runs as it does on schedule

#### Scenario: Anyone else
- **WHEN** the route is called with no secret, a wrong secret, or as a signed-in tenant
- **THEN** the response is 401 and nothing runs

#### Scenario: No secret configured
- **WHEN** the environment has no job secret
- **THEN** only a signed-in admin can run the job

### Requirement: One run at a time, safe to repeat
The system SHALL let only one run proceed at a time and SHALL make a repeated run on the same day change nothing that the earlier run already did. Each run SHALL store a summary of what it charged and sent.

#### Scenario: Overlapping runs never send twice
- **WHEN** two runs reach the same notice for the same tenant
- **THEN** only one of them sends it

#### Scenario: Overlapping calls
- **WHEN** a second call arrives while a run is in progress
- **THEN** the second call is answered 409 and does nothing

#### Scenario: Run again the same day
- **WHEN** the job runs twice on 2026-11-07
- **THEN** the second run charges no fee twice and sends no email twice

#### Scenario: Summary
- **WHEN** a run finishes
- **THEN** a record for that day lists the late fees charged, the emails sent and any errors

### Requirement: Late-fee notice
The system SHALL email each tenant on a lease, once, when the job charges a late fee on it. The email names the month, the fee, the lease's address and the total owed, and links to `/payment`. It is sent from Lehman Family LLC.

#### Scenario: Fee charged
- **WHEN** the run on 2026-11-07 charges a $75.00 late fee for November on a lease with two tenants
- **THEN** each tenant gets one late-fee email for November

#### Scenario: Email fails
- **WHEN** sending one tenant's email fails
- **THEN** the failure is recorded in the run summary, the response is 500 so Cloud Scheduler retries, and a later run sends it again; the fee itself stays charged once

### Requirement: Due-date reminders
The system SHALL email each tenant on a lease a reminder 7 days before, and on, the due date of each rent month and of the deposit, when that amount is not yet paid in full. All reminders a lease has on the same run go to each tenant in one email, which lists each amount with its due date and the total. A late-fee notice stays a separate email. A reminder is sent only on its day; a reminder for a day with no run is not sent later.

#### Scenario: Seven days before
- **WHEN** the run on 2026-10-25 finds November's $1,500.00 rent, due 2026-11-01, unpaid
- **THEN** each tenant on the lease gets one reminder naming the amount still owed, the due date and a link to `/payment`

#### Scenario: On the due day
- **WHEN** the run on 2026-11-01 finds November's rent still not paid in full
- **THEN** each tenant gets one due-today reminder

#### Scenario: Already paid
- **WHEN** November's rent was paid in full before 2026-10-25
- **THEN** no reminder is sent for it

#### Scenario: Deposit due
- **WHEN** a $1,000.00 deposit due 2026-11-15 is unpaid on 2026-11-08
- **THEN** each tenant gets a deposit reminder

#### Scenario: Rent and deposit on the same day
- **WHEN** a lease starting 2026-11-15 owes its prorated November rent and its $1,000.00 deposit, both due 2026-11-15, on 2026-11-08
- **THEN** each tenant gets one email listing both amounts, their due date and the total, not one email per amount

#### Scenario: Late fee on a reminder day
- **WHEN** a run charges a late fee on a lease that also has a reminder that day
- **THEN** each tenant gets the late-fee notice and the reminder as two separate emails

#### Scenario: Ended lease
- **WHEN** a lease has ended
- **THEN** no reminders are sent for it

### Requirement: Problems reach the admins
The system SHALL log each run's errors and warnings, count both in the response, and email them to every admin user, without repeating an unchanged problem on every run.

#### Scenario: Warning
- **WHEN** a run finishes with a warning that was not emailed in the last 7 days
- **THEN** every admin gets one email listing it, and the response is still 200

#### Scenario: Same warning again
- **WHEN** the same warning comes up on later days
- **THEN** it is emailed again only after 7 days

#### Scenario: Error
- **WHEN** a run finishes with an error and Cloud Scheduler retries it the same day
- **THEN** the admins are emailed about that error once that day

#### Scenario: Report cannot be sent
- **WHEN** the email to the admins fails, or no admin has an email address
- **THEN** the run's outcome is unchanged and the next run reports the problem to each admin who did not get it, even if it is gone by then

#### Scenario: Whole run fails
- **WHEN** a run cannot read the leases at all
- **THEN** the response is 500 and the admins are emailed about it

#### Scenario: Nothing wrong
- **WHEN** a run has no errors or warnings
- **THEN** no email is sent to the admins

### Requirement: Monthly MRR snapshot
The system SHALL save, in each daily run, the MRR and the number of leases in effect that day as the snapshot of the current month in the business time zone, replacing that month's earlier value and leaving other months unchanged.

#### Scenario: Month in progress
- **WHEN** the job runs on March 10 and again on March 11 after a new lease started
- **THEN** March's snapshot holds the March 11 value

#### Scenario: Finished month
- **WHEN** the job runs on April 1
- **THEN** April's snapshot is created and March's keeps its last value

#### Scenario: Leases cannot be read
- **WHEN** a run cannot read the leases
- **THEN** no snapshot is written and the existing one is kept

#### Scenario: Snapshot cannot be saved
- **WHEN** saving the snapshot fails
- **THEN** the rest of the run still happens and the failure is reported as an error of the run

#### Scenario: Unusable lease
- **WHEN** a lease has no usable rent or start date
- **THEN** no snapshot is written, because its MRR would be wrong, and the error names the lease

### Requirement: Fee lookups do not fail the run
The system SHALL report Stripe fees that could not be looked up in a daily run as one warning, not as an error, and SHALL do every other part of the run regardless. The same warning with a different number of payments SHALL NOT count as a new one when deciding whether to email it again.

#### Scenario: Stripe refuses the lookups
- **WHEN** Stripe refuses every fee lookup in a run
- **THEN** late fees, autopay and emails are handled as usual, the run succeeds, and one warning gives the number of fees that could not be read

#### Scenario: Another payment the next day
- **WHEN** admins were emailed that 12 fees could not be read and the next day it is 13
- **THEN** they are not emailed about it again until a week has passed

#### Scenario: Slow Stripe
- **WHEN** lookups have taken 20 seconds in a run
- **THEN** no more are started in that run, and the rest are left for the next

### Requirement: A missed run reaches a person
Each environment SHALL have an alert, independent of the job and the site, that emails a configured address when no run started by Cloud Scheduler has succeeded for a day. It SHALL not raise an alarm while the day's run and its retries are still due.

#### Scenario: Job does not run
- **WHEN** the scheduler job is paused or missing at the scheduled time, and no run was forced after the previous scheduled one
- **THEN** an email is sent within about two hours of that time

#### Scenario: Every attempt fails
- **WHEN** the run and all its retries fail or stop before the end, and no run was forced after the previous scheduled one
- **THEN** an email is sent within about two hours of the scheduled time

#### Scenario: A retry succeeds
- **WHEN** the first attempt fails and a retry succeeds
- **THEN** no email is sent by the alert

#### Scenario: Missed run after a late forced run
- **WHEN** a run was forced later in the day and the next scheduled run is missed
- **THEN** an email is sent once 24 hours have passed since the forced run

#### Scenario: Problem lasts
- **WHEN** no run succeeds on the following days either
- **THEN** the email is sent again each day

#### Scenario: Clocks change
- **WHEN** 25 hours pass between two successful runs because daylight saving time ends
- **THEN** no email is sent

#### Scenario: Setup is repeated
- **WHEN** the setup script runs again for the same project
- **THEN** the existing alert is updated and no second one is created
