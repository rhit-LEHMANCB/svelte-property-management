## ADDED Requirements

### Requirement: Failed saves are shown
The system SHALL tell the user when a form's save gets no answer from the server or an unexpected one, and SHALL keep what was typed. This covers contact info, emergency contacts, insurance, maintenance requests, leases and properties.

#### Scenario: Save gets no answer or an unexpected one
- **WHEN** the connection drops or the server fails while a form is being saved
- **THEN** the form shows that it could not be saved and to try again, in sight of the Save button
- **AND** the fields keep what was typed

#### Scenario: Trying again works
- **WHEN** the next save succeeds
- **THEN** the message goes away

### Requirement: Error pages
The system SHALL show a page that cannot be loaded in the app's own look, with what happened in plain words and a link to a page the user can open. It SHALL NOT show a server's internal message.

#### Scenario: Inside the app
- **WHEN** a signed-in user opens a page that fails, such as a missing property
- **THEN** the message is shown inside the app's layout, with its navigation

#### Scenario: Unknown address
- **WHEN** a signed-in user opens an address the app does not have
- **THEN** the page says it was not found, answers 404 and links to the home page

### Requirement: Responses are not shared between visitors
The system SHALL mark every page and data response the app renders as private, so no shared cache serves one user's page to someone else.

#### Scenario: Missing page of a signed-in user
- **WHEN** a signed-in user opens an address that answers 404 and another visitor then opens the same address
- **THEN** the other visitor gets their own answer, never the first user's page
