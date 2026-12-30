# Proposal

## Why

When something goes wrong at a property, an admin has no record of who to call for a tenant. The admin user modal already has an "Emergency Info" tab, but it always says "No emergency contact on file" because nothing can save one (#22).

## What Changes

- Tenants get an "Emergency contacts" card on `/profile`, saved separately from their contact info. It holds up to two contacts: name, relationship and phone are required, email is optional. The first contact is required and the second is optional.
- The Emergency Info tab in the admin user modal shows the saved contacts, with phone and email as links.
- The tenant dashboard gets an "Emergency contacts" card that says "Missing" or "On file" and links to the form. It never blocks the app.
- The admin users list marks tenants on a current lease who have no emergency contact.
- **Changed behavior:** the existing "No insurance on file" marker follows the same rule. It now marks only tenants on a current lease, and no longer marks past, upcoming or never-assigned tenants.

Out of scope: medical, pet, vehicle or free-text notes; admin editing; making contacts mandatory; reminder emails; notifying the contacts; export or print; a row in the admin "Needs attention" card.

## Capabilities

### New Capabilities
- `emergency-contacts`: tenants record who to call in an emergency, who may read and change that, and how admins see it.

### Modified Capabilities
- `home-dashboards`: the tenant dashboard gains an emergency contacts card.
- `renters-insurance`: the missing-insurance flag applies only to tenants on a current lease.

## Impact

- **Pages:** `/profile` (new form action and card), `/` (new card), `/admin/users` (markers and modal tab).
- **Code:** `src/lib/schemas/index.ts`, `UserInfoModal.svelte`, `UsersListView.svelte`, the three pages' server and page files, and one new form component.
- **Data:** a new optional `emergencyContacts` field on `users/{uid}`. No migration, index or rules change. Deleting a user removes it with the document.
- **Existing tests:** the insurance-marker end-to-end tests need a current lease in their seed data, and profile tests that look for a "Save" button must match it exactly.
- **Rollout:** no new secrets, variables, or Stripe or Firebase console changes.
