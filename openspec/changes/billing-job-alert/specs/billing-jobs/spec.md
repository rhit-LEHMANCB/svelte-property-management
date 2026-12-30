## ADDED Requirements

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
