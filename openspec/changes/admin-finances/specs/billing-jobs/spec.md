# Spec Delta

## ADDED Requirements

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

### Requirement: Fee lookups do not fail the run
The system SHALL report Stripe fees that could not be looked up in a daily run as one warning, not as an error, and SHALL do every other part of the run regardless.

#### Scenario: Stripe refuses the lookups
- **WHEN** Stripe refuses every fee lookup in a run
- **THEN** late fees, autopay and emails are handled as usual, the run succeeds, and one warning gives the number of fees that could not be read
