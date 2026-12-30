## MODIFIED Requirements

### Requirement: Search lists in the browser
The system SHALL let a user filter a list by typing in a labeled search field, matching case-insensitively against the visible text of the rows already loaded, without a new server request.

#### Scenario: Filter users
- **WHEN** an admin types part of a last name into the users search
- **THEN** only matching users are listed, the page resets to the first page, and the page count reflects the matches

#### Scenario: Clear search
- **WHEN** the admin clears the field
- **THEN** all rows are listed again

#### Scenario: One clear button
- **WHEN** the search field has text
- **THEN** only the app's own "Clear search" button is shown in it
