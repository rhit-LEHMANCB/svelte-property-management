# emergency-contacts Specification

## Purpose
Tenants record who to call in an emergency, so an admin can reach someone when a tenant cannot be reached.

## ADDED Requirements

### Requirement: Record emergency contacts
The system SHALL let a tenant save one or two emergency contacts from an "Emergency contacts" card on `/profile`. Each contact has a name, relationship and phone number, which are required, and an optional email.

#### Scenario: One contact
- **WHEN** a tenant saves a first contact with a name, relationship and valid phone number, and leaves the second contact out
- **THEN** exactly that contact is stored, a success message shows, and it is still in the form after a reload

#### Scenario: Two contacts
- **WHEN** a tenant saves two complete contacts
- **THEN** both are stored in the order entered

#### Scenario: Change a contact
- **WHEN** a tenant edits a saved contact and saves
- **THEN** the new values replace the old ones

#### Scenario: Surrounding spaces
- **WHEN** a value is entered with spaces before or after it
- **THEN** it is stored without them

#### Scenario: Country code
- **WHEN** a tenant types or pastes a phone number with a leading 1 or +1 before its ten digits
- **THEN** the field drops the country code and the ten-digit number is stored

### Requirement: Validate emergency contacts
The system SHALL refuse an invalid submission without writing anything, and SHALL show an error on each field that is wrong. Name and relationship are 1 to 100 characters after trimming, the phone number passes the same check as the profile phone number, and a given email must be valid.

#### Scenario: Missing phone number
- **WHEN** a tenant submits a first contact without a phone number
- **THEN** nothing is saved and the phone field shows an error

#### Scenario: Only spaces
- **WHEN** the name or relationship contains only spaces
- **THEN** nothing is saved and that field shows an error

#### Scenario: Incomplete second contact
- **WHEN** any field of the second contact is filled in but its name, relationship or phone number is empty
- **THEN** nothing is saved and each missing field of the second contact shows an error

#### Scenario: Blank second contact
- **WHEN** every field of the second contact is empty
- **THEN** it is ignored and the first contact is saved

#### Scenario: Save fails
- **WHEN** the data store rejects the write, the request fails, or the server answers with an unexpected error
- **THEN** the card shows an error and keeps what the tenant typed

### Requirement: At least one contact stays on file
The system SHALL let a tenant remove the second contact, and SHALL NOT let them save with no first contact.

#### Scenario: Remove the second contact
- **WHEN** a tenant with two contacts removes the second and saves
- **THEN** only the first contact is stored

#### Scenario: Clear the first contact
- **WHEN** a tenant empties the first contact and saves
- **THEN** the save is refused with field errors and the stored contacts are unchanged

### Requirement: Emergency contacts save separately
The system SHALL save emergency contacts and profile contact info independently, and SHALL NOT send emergency contacts to Stripe or to any email.

#### Scenario: Saving contact info
- **WHEN** a tenant saves their contact info
- **THEN** their emergency contacts are unchanged

#### Scenario: Saving emergency contacts
- **WHEN** a tenant saves emergency contacts
- **THEN** their name, email and phone number are unchanged, no Stripe call is made and no email is sent

### Requirement: Emergency contact access
The system SHALL let only a tenant change their own emergency contacts, and SHALL return them only to that tenant and to admins.

#### Scenario: Co-tenant
- **WHEN** another tenant on the same lease uses the app
- **THEN** no page or response gives them this tenant's emergency contacts

#### Scenario: Admin profile
- **WHEN** an admin opens `/profile`
- **THEN** the "Emergency contacts" card is not shown

#### Scenario: Admin submits the form
- **WHEN** an admin posts to the emergency contacts action
- **THEN** the response is 403 and nothing is written

#### Scenario: Signed out
- **WHEN** a signed-out visitor posts to the emergency contacts action
- **THEN** nothing is written and the existing signed-out handling applies

### Requirement: Admin views emergency contacts
The system SHALL show a user's emergency contacts, read-only, on the Emergency Info tab of the admin user modal.

#### Scenario: Contacts on file
- **WHEN** an admin opens the Emergency Info tab for a tenant with contacts
- **THEN** each contact's name, relationship and phone number are shown, with the email if there is one, and the phone number and email are links that call and write to them

#### Scenario: None on file
- **WHEN** the user has no emergency contacts
- **THEN** the tab shows "No emergency contact on file"

### Requirement: Missing emergency contact flag
The system SHALL mark tenants who are on a current lease and have no emergency contact in the admin users list.

#### Scenario: Current tenant without a contact
- **WHEN** an admin views the users list and a tenant on a current lease has no emergency contact
- **THEN** a warning badge appears on their avatar with the text "No emergency contact on file"

#### Scenario: Not on a current lease
- **WHEN** a tenant has no lease, or only ended or upcoming leases
- **THEN** they are not marked

#### Scenario: Insurance missing too
- **WHEN** a tenant on a current lease has neither insurance nor an emergency contact
- **THEN** one warning badge appears with both "No insurance on file" and "No emergency contact on file"
