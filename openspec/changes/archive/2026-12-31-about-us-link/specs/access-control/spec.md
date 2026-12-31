## MODIFIED Requirements

### Requirement: Role-specific navigation
The system SHALL show admins Home, Maintenance, Properties, Users, Finances and Profile, and tenants Dashboard, Maintenance, Payment, Profile, Insurance and About Us.

#### Scenario: Navigation per role
- **WHEN** the nav renders
- **THEN** the items match the user's role

#### Scenario: About Us
- **WHEN** a tenant opens About Us
- **THEN** https://lehmanfamilyllc.com opens in a new tab and the app stays open
