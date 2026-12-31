## MODIFIED Requirements

### Requirement: Record policy
The system SHALL let a signed-in user save company name, policy number, start date and end date to their user document under `insurance`.

#### Scenario: Valid submission
- **WHEN** company name and policy number are 1 to 100 characters and the end date is after the start date
- **THEN** the dates are stored as formatted date strings and the form returns "Form submitted"
- **AND** the page says "Successfully updated insurance info."

#### Scenario: End date not after start date
- **WHEN** the end date is on or before the start date
- **THEN** validation fails with "End date must be after start date" on the end date field
