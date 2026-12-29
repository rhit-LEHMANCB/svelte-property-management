## ADDED Requirements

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
