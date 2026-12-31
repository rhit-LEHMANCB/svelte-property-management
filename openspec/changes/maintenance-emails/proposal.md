## Why

Nobody hears about maintenance requests: admins find new ones only by opening the app, and tenants are not told when theirs is done. A closed request can be closed again, which overwrites its note, and only 5 requests per list can be seen. (#198, #44)

## What Changes

- Every admin gets an email about a new request; the tenant who sent it gets one when it is closed.
- A request can be closed once. A second attempt is refused and keeps the first note.
- The lists show every request, in pages. Tenants see their own and those sent while they had a lease at the property, so that lifting the limit does not show them what earlier tenants reported.
- Changing the email on the profile checks the password against the address the account signs in with. (#119)
- QA runs trim their credentials and delete the files that can hold the typed password. (#190, #60)

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `maintenance-requests`: emails, closing once, full lists, earlier tenants' requests hidden.
- `home-dashboards`: the open request count matches the Maintenance page.
- `user-profile`: password check on an email change.

## Impact

New `src/lib/server/maintenance.ts`; the maintenance pages, the close endpoint, email templates, the profile action and `playwright.config.ts`. Requests store `submitterId` from now on; older ones close without an email.
