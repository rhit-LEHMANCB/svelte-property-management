# Lifecycle: add-tenant-emergency-contacts

- Branch: `feat/tenant-emergency-info`
- Stage: **complete (archived automatically on 2026-12-30 after the production release `92c6e87`)**
- Review round: 2 of 5
- QA cycle: 2 of 3
- Started: 2026-12-29

## Interview summary
(confirmed by the user: yes, 2026-12-29)

**Goal.** Tenants record who to call in an emergency, and admins can look it up. Today the admin user modal has an "Emergency Info" tab that always says "No emergency contact on file", and nothing can save one. Closes #22.

**In scope**
- An "Emergency contacts" card on `/profile`, for tenants only, saved separately from contact info.
- Up to two contacts. The first is required, the second optional. Each has name, relationship and phone (required) and email (optional).
- The admin user modal's Emergency Info tab shows the saved contacts, with phone and email as links.
- An "Emergency contacts" card on the tenant dashboard: "Missing" with an add link, or "On file" with an update link. It never blocks the app.
- A "No emergency contact on file" marker on the admin users list, for tenants on a current lease only.
- The existing "No insurance on file" marker changes to the same rule: tenants on a current lease only.

**Out of scope.** Medical, pet, vehicle or free-text notes; admin editing; required completion; emails or periodic reminders to confirm details; notifying the contacts; export or print; an admin "Needs attention" row.

**Roles.** A tenant reads and writes only their own contacts. Admins read everyone's and edit none. Admins have no contacts card on their own profile, and the server refuses the save. Signed-out users get the existing 401 or sign-in redirect. Co-tenants do not see each other's contacts.

**Data.** New optional field `emergencyContacts` on `users/{uid}`: an array of 1 or 2 `{ name, relationship, phoneNumber, email }`. No migration: a missing field means none on file. Deleting a user deletes it with the document. Firestore rules stay closed to clients.

**Behavior and edge cases**
- At least one contact must stay: contacts can be changed and the second removed, but not all cleared.
- Removing the first while a second exists: the tenant overwrites the first; there is no reordering.
- A second contact that is started must be complete. A fully blank one is ignored.
- Invalid input writes nothing and shows field errors; a failed save shows an error and keeps what was typed.
- Saving contact info does not touch emergency contacts, and the reverse.

**Security and privacy.** This is personal data about people who have no account. It is not logged, emailed or sent to Stripe, and is returned only to its tenant and to admins.

**Acceptance**
- WHEN a tenant saves one valid contact THEN it is there after a reload, and the dashboard card says "On file".
- WHEN an admin opens that tenant's Emergency Info tab THEN the name, relationship, phone and any email show.
- WHEN a tenant on a current lease has no contact THEN the users list marks them; WHEN their lease has ended or not started THEN neither marker shows.
- WHEN a tenant submits a contact without a phone number THEN nothing is saved and the phone field shows an error.

**Rollout.** No new secrets, variables, indexes, or Stripe or Firebase console changes.

**Conflicts.** The insurance marker change modifies the `renters-insurance` "Missing-insurance flag" requirement, which marks every tenant today.

**Assumptions.** Name and relationship are free text, up to 100 characters. Phone uses the profile form's check. The dashboard card shows for every tenant, with or without a lease, as the insurance card does. "Current lease" is the users page's existing rule.

## Gate A
Approved: yes, by the user in chat, 2026-12-29 22:08 EST
Accepted preflight gaps: plain `npm run lint` fails on Windows line endings, and `npm run check:server` cannot run on Windows. Both run in the PR check. QA sign-in was not tried.

## Design pass
2026-12-29. Design: https://claude.ai/artifact/TJbThxiwHmUSQLqdRU4D14 (private). 8 screens at desktop and phone width, images in `design/`. Decisions are in `design-notes.md`.

Revised at the user's request before approval: the contacts no longer sit in panels inside the card.

## Implementation notes
- Deliberate difference from the mockup: the dashboard's "Missing" badge uses the same style as the "Missing" badge on the Renters insurance card beside it, which the app draws paler than the mockup's pink.
- Added while building: saving one form on `/profile` keeps unsaved text in the other, and a second contact whose phone field was only focused (the mask leaves a "(") counts as blank.
- Deliberate difference from the mockup: the "saved" toast sits at the bottom centre, where the app shows every toast, not at the bottom right.
- Changed after QA cycle 1: a save that gets no answer or an unexpected error now shows the "could not be saved" message (it was only in the console); a leading country code 1 is dropped from phone numbers instead of cutting off the last digit; an empty phone field no longer shows "(" when it gets focus.
- Kept after QA cycle 1: digits after the tenth are dropped as they are typed, so a phone extension cannot be stored. The field shows exactly what is saved.
- Kept after QA cycle 2: typing an extra digit into the middle of a full number pushes the last digit out, as in the profile phone field. A request that is never answered shows the message only when the browser or the hosting gives up on it; there is no timer of our own. The "Save fails" scenario was reworded to say "the request fails" instead of "gets no answer".

## Preflight
2026-12-29, on the code before this change. GitHub backend: `gh`.

| Check | Result |
| --- | --- |
| `gh` login with `repo` and `workflow` | pass |
| Commit and push | pass (branch pushed) |
| Dev deploy on `develop` | pass (last 3 runs) |
| Dev site | responds (200) |
| Playwright, Chromium, Java 21 | pass |
| QA credentials in `.env.qa` | all 4 set, no stray spaces, untracked; sign-in not tried |
| ESLint, type check, `npm test`, build | pass |
| `npm run test:e2e` | pass (212) |
| Prettier | pass with `--end-of-line auto`; plain `npm run lint` fails here because Windows checks files out with CRLF |
| `npm run check:server` | cannot run on Windows (the script builds a `C:\\C:\\` path); runs in the PR check |
| Secrets and variables for this change | none needed |

Local setup: this worktree's ignored `.env` is a copy of the main checkout's (dev project) with a throwaway `JOBS_SECRET` added. On Windows, run QA with `npx playwright test --project=qa`.

## Review rounds
- Round 1 (2026-12-29): 0 blockers, 0 majors, 1 minor, 1 nit. Both fixed: only the phone field ignores mask punctuation when deciding whether the second contact is blank; emails are limited to 320 characters. No further round needed.
- Round 2 (2026-12-29, the fixes after QA cycle 1): 0 blockers, 0 majors, 1 minor, 2 nits. All fixed: the cause of a failed save is still written to the browser console; the spec covers unanswered saves and country codes; the QA suite's state file is ignored by git.

## Out-of-scope observations
(only QA observations outside this change's scope, to turn into issues at wrap-up; review findings are fixed, never listed here)
- The app's other forms (contact info, insurance, maintenance, lease, property, password reset) also show nothing when a save gets no answer or an unexpected server error.
- The phone field in Contact info on `/profile` still cuts off the last digit of a number pasted with a leading +1.

## QA report
Evidence: branch `qa-evidence/add-tenant-emergency-contacts`, folder `openspec/changes/add-tenant-emergency-contacts/qa/screenshots/` (cycle 1, and `cycle-2/`). Full dashboard and payment page screenshots were left out because they show a dev property's street address and the repository is public.

**Cycle 1** (`534b858`): no failing scenario. It noticed that a dropped connection or unexpected server error showed nothing, that a leading +1 cut off the last digit, and that an empty phone field showed "(" when focused. All three were fixed in PR 214.

**Cycle 2** (`7b602a7`, fresh agent): pass, no failing scenario.

- Passed: saving, changing and removing contacts, every validation rule, country codes, failed saves (offline, aborted, 500, 502; simulated in the browser), admin and signed-out refusals, the admin tab, both users-list markers for current, ended, upcoming and no lease, all top-level pages for both roles.
- Passed in cycle 1 only, because the QA tenant now has a contact that cannot be removed: the "Missing" dashboard card, the empty form, "Never blocking".
- Partly checked: co-tenant privacy (a tenant received no other person's records, but no second tenant could sign in).
- Not tested on dev: saving contact info while contacts exist, the dashboard of a tenant without a lease, that a save causes no Stripe call or email. Automated tests cover the rules against fakes.
- Design: matches the mockup except the two deliberate differences above.

**Left on dev:** the QA tenant keeps one contact, `qa-contact`. All leases, properties and users that QA created were deleted.

## Verification checklist for the human
Highest risk first. Use the dev site or emulators.

1. **Co-tenant privacy.** Two tenants on one lease: A saves contacts, then B opens `/`, `/profile`, `/payment` and `/maintenance`. Expect nothing of A's contacts.
2. **Contact info keeps the contacts.** A tenant with a phone number and two contacts changes Contact info, saves and reloads. Expect both contacts unchanged.
3. **Real phone.** On iOS and Android, autofill or paste a +1 number, correct a middle digit, save. Expect the number you meant.
4. **Poor connection.** Save on a very weak signal and wait. Expect a success or error message in the end, with the text kept.
5. **New tenant.** Open `/` before saving a contact, with and without a lease. Expect "Missing", a link to the form, and nothing blocked.
6. **Admin links.** On a phone, open Users, a tenant, Emergency Info, and tap the phone and email. Expect the dialer and mail app with the right values.

## Halted
(only if the run halted: stage, reason, evidence, next step for a human)

## Archive
Archived automatically on 2026-12-30 after the production release `92c6e87` ([workflow run](https://github.com/rhit-LEHMANCB/svelte-property-management/actions/runs/52686125958)). That marks this lifecycle complete.
