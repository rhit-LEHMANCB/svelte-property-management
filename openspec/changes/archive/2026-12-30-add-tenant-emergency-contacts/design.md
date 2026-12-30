# Design

## Context

See proposal.md for motivation. What shapes the approach:

- Renters insurance is the closest pattern: a map on `users/{uid}`, a superforms action, and display in the admin modal.
- `/profile` is shared by both roles and already has a superforms `contact` action and a plain `photo` action.
- The authenticated layout returns the signed-in user's own document, and `/admin/users` returns whole user documents to admins. Lease data gives co-tenants names only.
- `/admin/users` already works out each tenant's current lease, but exposes only the property, which is null when the property has no address record.

## Goals / Non-Goals

**Goals:** reuse the existing form, card and modal parts; keep all access decisions on the server.

**Non-Goals:** a general contact list, reordering contacts, or changing how the profile contact form works.

## Decisions

**Store an array on the user document.** `emergencyContacts: [{ name, relationship, phoneNumber, email }]` with 1 or 2 entries and `email: ''` when not given. One read serves every screen and user deletion already covers it. A separate collection would hide the data from the tenant's own layout payload, but adds reads and a deletion step for no access gain, since clients cannot read Firestore at all.

**Post flat fields, store an array.** The form has `name`, `relationship`, `phoneNumber`, `email` and the same four prefixed `second`. A flat form works as a normal post like the app's other forms; nested data would need superforms' JSON mode. Two small functions in `src/lib/emergencyContacts.ts` convert between the form and the stored array, and tolerate a missing or malformed stored value by treating it as none on file.

**One schema on both sides.** `emergencyContactsSchema` trims, checks the first contact, and checks the second only when any of its fields is filled. Errors attach to the second contact's own fields.

**A named action, `?/emergency`.** It sits beside `contact` and `photo`. It reads the user document, answers 403 for an admin, and updates only `emergencyContacts`. The two superforms on the page get explicit ids so a response reaches only its own form.

**A separate component.** `EmergencyContactsForm.svelte` keeps the profile page readable. The second contact is hidden behind "Add a second contact"; "Remove" clears and hides it, and takes effect on save.

**One rule for list markers.** `/admin/users` adds `hasCurrentLease` to each row from its existing current-lease map. Both markers use it, so they cannot disagree. The property is not used for this because it can be null for a tenant who does have a current lease.

**Links.** `tel:` links keep only digits and a leading plus. The dashboard links to `/profile#emergency-contacts`.

## Risks / Trade-offs

- [Contacts are personal data of people without accounts] → Returned only to the tenant and admins, never logged, emailed or sent to Stripe; tests cover the co-tenant and Stripe cases.
- [Past tenants lose the insurance marker] → Requested by the owner; the modal's Insurance tab still shows "No insurance info".
- [The phone mask allows only 10-digit US numbers] → Same limit as the profile phone field today; a foreign contact cannot be entered with scripts on.
- [A second "Save" button on `/profile` breaks loose test selectors] → It is labelled "Save contacts", and existing tests match "Save" exactly.

## Migration Plan

Deploy normally. A missing field means none on file. Rolling back leaves an unused field on user documents, which older code ignores.
