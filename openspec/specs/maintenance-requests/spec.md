# maintenance-requests Specification

## Purpose
Tenants report problems at their property, and admins review and close them with a note of the work done.

## Requirements

### Requirement: Submit request
The system SHALL let a tenant on a current lease submit a request with a subject and description for that lease's property.

#### Scenario: Valid submission
- **WHEN** subject is 1 to 50 characters and description is 1 to 10,000
- **THEN** a `maintenance` document is created with `status: "Open"`, the tenant's `propertyId`, `propertyAddress` (street, city, state), `submitter` (full name), `submitterId` (their user id, never sent to other tenants) and a server `dateAdded`

#### Scenario: Invalid form
- **WHEN** validation fails
- **THEN** nothing is created and the form returns "Invalid form"

#### Scenario: Lease ended
- **WHEN** a tenant whose lease has ended, and who has no other current lease, submits a request
- **THEN** nothing is created and they are redirected to `/`

### Requirement: Tenant request list
The system SHALL show a tenant the open requests (newest first by `dateAdded`) and closed requests (newest first by `dateClosed`) of their own property that they sent, or that were sent while they had a lease there, in one "Your requests" card with "Open (n)" and "Closed (n)" tabs, where n is the number of requests under that tab. The list pages, sorts and searches all of them.

#### Scenario: View
- **WHEN** a tenant opens `/maintenance`
- **THEN** only requests with their `propertyId` appear

#### Scenario: Switch tabs
- **WHEN** a tenant selects the "Closed" tab
- **THEN** the closed requests replace the open ones in the same card, and the tab is announced as selected

#### Scenario: No current lease
- **WHEN** a tenant without a current lease opens `/maintenance`
- **THEN** the page stays open and, in place of the form and lists, a "Your requests" card says that requests open when their upcoming lease starts (naming its address and start date), or that no property is assigned when there is no upcoming lease

#### Scenario: Earlier tenants
- **WHEN** the property has requests from before the tenant's first lease there, or from between two of their leases
- **THEN** those requests are not shown, and the tenant's own always are (requests without a `submitterId` are matched by name, unless that is still "New User")

#### Scenario: More than 5 requests
- **WHEN** a tab has more than 5 requests
- **THEN** the others are on the next pages, and a search finds them

### Requirement: Admin request list
The system SHALL show admins all open requests (newest first) and closed requests (most recently closed first) across all properties, in one "Requests" card with "Open (n)" and "Closed (n)" tabs.

#### Scenario: View
- **WHEN** an admin opens `/admin/maintenance`
- **THEN** requests from all properties appear, in pages of 5 that can be made larger

### Requirement: Close request
The system SHALL let an admin close an open request, once, with a required `workDone` note.

#### Scenario: Close
- **WHEN** an admin posts `workDone` to `/api/request/{id}/close`
- **THEN** status becomes `Closed`, `dateClosed` is set to server time and `workDone` is saved

#### Scenario: Missing note
- **WHEN** `workDone` is empty
- **THEN** the response is 400 "Please provide work done."

#### Scenario: Already closed
- **WHEN** the request is already closed, also when two admins close it at the same time
- **THEN** the response is 409 "This request is already closed.", and the first note and date are kept

#### Scenario: Missing request
- **WHEN** the request does not exist
- **THEN** the response is 404 "This request no longer exists."

### Requirement: Maintenance emails
The system SHALL email every admin when a tenant submits a request, and the tenant who submitted it when it is closed. A failed email SHALL be logged without the address and SHALL NOT undo the submission or the closing.

#### Scenario: New request
- **WHEN** a tenant submits a request
- **THEN** every admin gets an email with the subject, description, property address, the tenant's name and a link to `/admin/maintenance`

#### Scenario: Closed request
- **WHEN** an admin closes a request
- **THEN** the tenant who sent it gets one email with the subject, the work done and a link to `/maintenance`

#### Scenario: Nobody to email
- **WHEN** the request was sent before user ids were stored, or its sender's account was deleted
- **THEN** it closes with no email

#### Scenario: Closing email fails
- **WHEN** the email about a closed request cannot be sent
- **THEN** the request stays closed and the admin sees "The request is closed, but the tenant could not be emailed."

#### Scenario: Typed text
- **WHEN** a subject, description or note has HTML or line breaks
- **THEN** the email shows the text as typed, and none of it is read as HTML

## Known Gaps
- `propertyAddress` and `submitter` are copied at submit time and not updated if the property or user is edited.
- There is no way for a tenant to edit or cancel a request.
- Requests from before `submitterId` was stored are matched to their sender by name only, so a tenant with (or who takes) an earlier tenant's name sees that person's old requests at the same property.
