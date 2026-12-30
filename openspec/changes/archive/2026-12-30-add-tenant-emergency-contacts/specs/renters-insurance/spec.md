# renters-insurance Specification

## MODIFIED Requirements

### Requirement: Missing-insurance flag
The system SHALL badge tenants who are on a current lease and have no insurance on file in the admin user list.

#### Scenario: Tenant without policy
- **WHEN** an admin views the user list and a user with `permissions == "user"` who is on a current lease has no `insurance`
- **THEN** a warning badge appears on their avatar with the text "No insurance on file"

#### Scenario: Tenant not on a current lease
- **WHEN** a tenant has no `insurance` and no lease, or only ended or upcoming leases
- **THEN** no insurance badge or text appears for them
