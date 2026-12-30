## MODIFIED Requirements

### Requirement: Malformed ID token
The system SHALL reject an ID token that is not a valid Firebase token as a client error, not a server error.

#### Scenario: Malformed ID token
- **WHEN** `POST /api/signin` receives an ID token that Firebase cannot verify
- **THEN** it responds 401 "Invalid ID token" and sets no cookie

#### Scenario: Missing ID token
- **WHEN** `POST /api/signin` receives no `idToken`, an empty one, or one that is not text
- **THEN** it responds 401 "Invalid ID token" and sets no cookie

### Requirement: Password reset completion
The system SHALL let a user set a new password at `/reset` using the Firebase `oobCode` from the emailed link, and then send them to `/signin`.

#### Scenario: Valid link and password
- **WHEN** `mode=resetPassword`, the code verifies, and the new password satisfies the password policy
- **THEN** the password is changed and a success modal offers to continue

#### Scenario: Wrong mode
- **WHEN** `mode` is not `resetPassword`
- **THEN** the response is 400 with "Invalid action" and the reset form is not shown
- **AND** the page says the link does not work and links to `/forgot`

#### Scenario: Missing code
- **WHEN** `mode=resetPassword` but there is no `oobCode`
- **THEN** the response is 400 with "Invalid action" and the reset form is not shown
- **AND** the page says the link does not work and links to `/forgot`

#### Scenario: Continue after a reset
- **WHEN** the user presses Continue in the success modal
- **THEN** the browser goes to `/signin` without a "Leave site?" prompt, whatever `continueUrl` the link carried
- **AND** `/signin` shows "Your password was changed. Please sign in."

#### Scenario: Used or expired link
- **WHEN** the user submits a new password and the code was already used or has expired
- **THEN** the password is not changed and the page says so, with a link to `/forgot`
