## ADDED Requirements

### Requirement: Page titles
The system SHALL give every page a title made of the page's name and "Lehman Family LLC", error pages included.

#### Scenario: Title of a page
- **WHEN** a user opens a page, by address or through a link in the app
- **THEN** the browser tab shows the page's heading followed by "| Lehman Family LLC"; sign-in, forgot password and reset password use those names

### Requirement: Crashes are described by the form
The system SHALL show the form's or dialog's own message, never "Internal Error", when a save or delete crashes on the server.

#### Scenario: The save crashes
- **WHEN** recording a payment is answered with an unexpected server error
- **THEN** the dialog says "The payment could not be saved. Please try again." and keeps what was typed
