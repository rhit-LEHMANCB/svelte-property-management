## MODIFIED Requirements

### Requirement: First login redirect
The system SHALL redirect users flagged `isFirstLogin` to `/profile` before showing other pages.

#### Scenario: Flagged user
- **WHEN** a user with `isFirstLogin` loads any authenticated page other than `/profile`
- **THEN** they are redirected 303 to `/profile`

#### Scenario: Flagged user opens the profile
- **WHEN** a user with `isFirstLogin` loads `/profile`
- **THEN** the page opens and asks for their name and phone number
