# user-management Specification

## Purpose
Admins create and remove user accounts. Accounts are never self-registered.

## Requirements

### Requirement: Create user
The system SHALL let an admin create a user by email through `POST /api/user/add`, and SHALL leave nothing behind when any step fails.

#### Scenario: New user
- **WHEN** an admin submits an email
- **THEN** a Firebase Auth user is created
- **AND** a Stripe customer is created
- **AND** a `users/{uid}` document is created with `permissions: "user"`, placeholder name "New User", empty phone, the `stripeID` and `isFirstLogin: true`
- **AND** the welcome email with a password-setup link is sent before the response

#### Scenario: Duplicate email
- **WHEN** the email already has an account
- **THEN** the response is 409, nothing is created, and the admin sees "An account with this email already exists."

#### Scenario: Auth creation fails
- **WHEN** Firebase rejects the email for another reason
- **THEN** the response is 500 and nothing else is created

#### Scenario: A later step fails
- **WHEN** the Stripe call, the Firestore write or the welcome email fails after earlier steps succeeded
- **THEN** the Auth user, Stripe customer and user document that were created are removed
- **AND** the response is 500

### Requirement: Delete user
The system SHALL let an admin delete a user through `DELETE /api/user/{userId}` and SHALL remove every link to that user, except records kept for history.

#### Scenario: Delete
- **WHEN** an admin deletes a user
- **THEN** the Auth account, the user document, the user's `junction_user_property` rows, the user's Stripe customer and all files under `users/{userId}/` are removed
- **AND** the user is removed from every lease they are on
- **AND** the user's maintenance requests, payment history and leases are kept

#### Scenario: Last tenant on a lease
- **WHEN** the deleted user was the only tenant on a lease
- **THEN** the lease is kept with no tenants, so its payment history stays, and the admin lease list shows it with no tenants

#### Scenario: Already gone
- **WHEN** the Stripe customer or Auth account no longer exists
- **THEN** that step counts as done and the rest completes

#### Scenario: Delete self
- **WHEN** an admin deletes their own account
- **THEN** the response is 400 and nothing is removed

### Requirement: User directory
The system SHALL list all users to admins, ordered by last name, with a modal showing a user's details.

#### Scenario: Admin lists users
- **WHEN** an admin opens `/admin/users`
- **THEN** every user document is shown ordered by `lastName`

### Requirement: Provider details stay in the logs
The system SHALL answer a failed create or delete of a user or property, a failed photo change and a failed request close with a fixed message, and SHALL write the provider's error text only to the server log.

#### Scenario: Stripe is down while a user is created
- **WHEN** creating the Stripe customer fails
- **THEN** the response is 500 with "The user could not be created. Please try again." and none of Stripe's text

### Requirement: Tell accounts apart for admins
The system SHALL show admins the email next to a person's name while that name is still the placeholder "New User", and next to a name that two of the people it is shown with share: the tenants of a lease, or all accounts on the Users and Finances pages. The question before deleting a user always includes the email. Maintenance requests keep the name stored when they were sent, which the other tenants of the property also see.

#### Scenario: Two tenants without a name
- **WHEN** an admin records a payment on a lease whose two tenants are both "New User"
- **THEN** "Paid by" lists each as "New User" with their email

#### Scenario: Tenants do not see the email
- **WHEN** a tenant opens the payment history of a lease they share with someone still called "New User"
- **THEN** the payer shows as "New User" without an email

## Known Gaps
- None at present.
