# app-platform Specification

## Purpose
Defines the runtime the app is built and deployed on, and the guarantee that the app's interactive UI and core flows keep working across framework and dependency upgrades.

## Requirements

### Requirement: Supported server runtime
The system SHALL build in CI and run its server-side rendering backend on a Node.js runtime that is supported by its hosting provider.

#### Scenario: CI and deploy use the supported runtime
- **WHEN** CI checks run or a deploy to the dev or production hosting project completes
- **THEN** the Node version in use is 22 or later and the deploy log shows no deprecated-runtime warning for the backend function

#### Scenario: Toolchain works on that runtime
- **WHEN** a developer runs lint, type-check, tests and build on Node 22
- **THEN** all of them pass

### Requirement: Modal dialogs keep working
The system SHALL present confirmation, form and detail dialogs that open on the triggering action, block the page behind them, and close on confirm, cancel or dismiss.

#### Scenario: Admin confirms a destructive action
- **WHEN** an admin starts deleting a user or property and confirms in the dialog
- **THEN** the dialog closes, the action completes and the list updates

#### Scenario: Admin cancels a dialog
- **WHEN** an admin opens a dialog and cancels it
- **THEN** the dialog closes and nothing changes

### Requirement: Notifications keep working
The system SHALL show a success or error notification after submitting forms and actions, and the notification SHALL go away on its own or on dismiss.

#### Scenario: Success notification
- **WHEN** a tenant submits a valid maintenance request
- **THEN** a success notification appears and the request is listed

#### Scenario: Error notification
- **WHEN** a form submission is rejected by validation
- **THEN** an error message is shown and the entered values are kept

### Requirement: Menus, autocompletes, tabs and pagination keep working
The system SHALL keep popup menus, autocomplete inputs, tab groups and paginated lists operable by mouse and keyboard, with the same options and results as before the upgrade.

#### Scenario: Autocomplete selection
- **WHEN** an admin types in an autocomplete input (for example choosing a tenant) and picks a suggestion
- **THEN** the chosen value fills the field and is submitted with the form

#### Scenario: Paginated list
- **WHEN** a list has more rows than one page and the user moves to the next page
- **THEN** the next rows are shown and the page indicator updates

#### Scenario: Tabs
- **WHEN** a user selects another tab on a page that has tabs
- **THEN** that tab's content is shown and the others are hidden

### Requirement: Navigation shell and theme preserved
The system SHALL present the app shell as an app bar plus navigation (a rail or sidebar on wide screens, a drawer on phones), with each role seeing the same navigation entries as before the redesign. The color theme and dark mode are defined by the appearance capability.

#### Scenario: Role-based navigation
- **WHEN** an admin and a tenant each sign in
- **THEN** each lands on their usual home page and sees only the navigation entries their role had before the redesign

#### Scenario: Small screens
- **WHEN** the app is opened at phone width
- **THEN** the navigation remains reachable and pages do not scroll horizontally

#### Scenario: Current page is indicated
- **WHEN** a user is on a page that has a navigation entry
- **THEN** that entry is visibly marked and exposed to assistive technology as the current page

### Requirement: Core flows unchanged
The system SHALL keep sign-in, sign-out, maintenance requests, property management, tenant assignment, user management, profile editing, renters insurance and rent payment behaving as described in their specifications.

#### Scenario: Regression suites
- **WHEN** the unit, handler and end-to-end suites run after the upgrade
- **THEN** they pass without changes to their expected behavior

#### Scenario: Payment start
- **WHEN** a tenant starts a rent payment on the dev site in Stripe test mode
- **THEN** they are sent to the hosted checkout with the correct amount

### Requirement: Controls wait for hydration
The system SHALL show buttons that depend on client-side scripts as disabled with a spinner until the page has hydrated, so that early clicks are not lost.

#### Scenario: Click before hydration
- **WHEN** a user clicks Make a Payment, a request close button, a dialog trigger or Sign in before hydration finishes
- **THEN** the control shows a spinner and does not act, and nothing is silently dropped

#### Scenario: After hydration
- **WHEN** hydration finishes
- **THEN** the spinner is removed and the controls work

#### Scenario: No scripts
- **WHEN** JavaScript is unavailable
- **THEN** the sign-in form still submits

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
