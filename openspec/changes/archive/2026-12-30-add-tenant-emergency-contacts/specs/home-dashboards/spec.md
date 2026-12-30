# home-dashboards Specification

## ADDED Requirements

### Requirement: Tenant emergency contacts card
The system SHALL show every tenant an "Emergency contacts" card on `/` with the status "On file" when at least one contact is saved and "Missing" otherwise, linking to the emergency contacts form on `/profile`. A missing contact SHALL NOT block any page.

#### Scenario: Missing
- **WHEN** a tenant with no emergency contact opens `/`
- **THEN** the card shows "Missing" and an "Add emergency contact" link that opens the form on `/profile`

#### Scenario: On file
- **WHEN** a tenant with saved contacts opens `/`
- **THEN** the card shows "On file", each contact's name and relationship, and an "Update emergency contacts" link

#### Scenario: No lease
- **WHEN** a tenant with no lease opens `/`
- **THEN** the card is still shown

#### Scenario: Never blocking
- **WHEN** a tenant with no emergency contact opens `/payment` or `/maintenance`
- **THEN** the page works as it did before
