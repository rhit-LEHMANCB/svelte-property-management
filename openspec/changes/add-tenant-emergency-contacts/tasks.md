# Tasks

## 1. Data and validation

- [ ] 1.1 Add `emergencyContactsSchema` (trimmed values, required first contact, second contact all-or-nothing) and verify with unit tests for each "Validate emergency contacts" scenario
- [ ] 1.2 Add `src/lib/emergencyContacts.ts` (types, form-to-stored and stored-to-form conversion, `tel:` value) and verify with unit tests, including missing and malformed stored values

## 2. Tenant profile

- [ ] 2.1 Load the form for tenants and add the `emergency` action (403 for admins, writes only `emergencyContacts`, error message on a failed write); verify with handler tests for saving, removal, access, failed writes, no Stripe call, and the contact form leaving contacts unchanged
- [ ] 2.2 Build `EmergencyContactsForm.svelte` to match the approved mockup and show it on `/profile` for tenants only; verify with component tests for the tenant and admin pages and both contact states
- [ ] 2.3 Add end-to-end tests for save and reload, field errors, adding and removing the second contact, and an admin seeing no card; make the existing profile tests match "Save" exactly; verify they pass

## 3. Tenant dashboard

- [ ] 3.1 Add the contacts summary to the dashboard load and the "Emergency contacts" card; verify with handler and component tests for Missing, On file and No lease
- [ ] 3.2 Extend an end-to-end test to follow the dashboard link to the form and see "On file" after saving; verify it passes

## 4. Admin users

- [ ] 4.1 Return `hasCurrentLease` from `/admin/users` and use it for both markers; verify with handler tests for current, ended, upcoming and no lease
- [ ] 4.2 Show one badge with a line per missing item in the users list; update the insurance end-to-end seed data to use leases and verify the marker scenarios pass
- [ ] 4.3 Show contacts with phone and email links on the Emergency Info tab; verify with an end-to-end test for contacts on file and none on file
- [ ] 4.4 Test that a co-tenant's dashboard, profile and payment data do not contain the other tenant's contacts; verify it passes

## 5. Integration

- [ ] 5.1 Verify `npm run lint`, `npm run check`, `npm test`, `npm run test:e2e` and `npm run build` all pass
