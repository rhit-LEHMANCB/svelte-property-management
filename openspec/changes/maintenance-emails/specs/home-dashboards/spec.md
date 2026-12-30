## MODIFIED Requirements

### Requirement: Tenant summary tiles
The system SHALL show a tenant three tiles on `/`: the balance owed across their leases (as Payment shows it) with the earliest due date and a "Make a payment" link, whether autopay is on for them on a current or upcoming lease, and the number of open maintenance requests Maintenance shows them for their property with a link to Maintenance. Each figure uses only the tenant's own leases, enrollment and property.

#### Scenario: Balance owed
- **WHEN** a tenant who owes $1,000.00 with rent due October 1 opens `/`
- **THEN** the balance tile shows $1,000.00, "Due October 1, 2026" and a "Make a payment" link to `/payment`

#### Scenario: Only an ended lease, still owing
- **WHEN** a tenant whose only lease has ended still owes $500.00
- **THEN** the "no property" notice is shown above a balance tile with $500.00 and a "Make a payment" link, and no autopay or maintenance tiles are shown

#### Scenario: Nothing owed
- **WHEN** a tenant owes nothing
- **THEN** the balance tile shows $0.00 and says nothing is due, with no payment link

#### Scenario: Autopay on
- **WHEN** the tenant is enrolled in autopay on a current or upcoming lease
- **THEN** the autopay tile shows "On" with a link to `/payment`; otherwise it shows "Off" and "Set up autopay"

#### Scenario: Open requests
- **WHEN** the tenant's property has 2 open maintenance requests
- **THEN** the maintenance tile shows 2 and links to `/maintenance`

#### Scenario: Another household's data
- **WHEN** another tenant on a different property has a balance, autopay and open requests
- **THEN** none of them affects this tenant's tiles
