# Lifecycle: record-manual-payments

- Branch: `record-manual-payments`
- Stage: **complete (archived automatically on 2026-12-29 after the production release `5de16e5`)**
- Review round: 3 of 5 (passed)
- QA cycle: 2 of 3 (passed)
- Started: 2026-12-28

## Interview summary
Approved: yes (2026-12-28)

**Goal.** An admin can record a payment received outside the app (check, cash, other) on a lease, so the balance, late fees, reminders and autopay all reflect it, and admins and tenants can see the lease's payment history.

**In scope**
- "Record payment" on each lease in the property's Leases tab, and on a new per-lease Payments page (linked from the Leases tab) that lists all payments and allows voiding manual ones. Works for upcoming, current and ended leases.
- Fields: amount, date received (default today), method (check with optional check number; cash; other with a required short description), what it pays for, who paid (optional, a tenant on the lease), private note (optional), email receipt (ticked by default).
- Payment history on `/payment` for tenants.
- Card, bank and autopay payments also store who paid and the method from now on, and the history shows them.

**Out of scope.** Refunds or voiding of online payments; editing a manual payment (void and record again); photos of checks; bulk entry, import, export or reports; a shortcut on admin home; backfilling the payer or method on past online payments; changing the "processing" note for pending bank payments, which still does not name the payer.

**Roles.** Only admins record and void. Tenants see the history of leases they are on. Everyone else is refused as on existing admin endpoints.

**Behavior**
- Split: automatic by default (late fees, deposit, then oldest rent), or rent only, deposit only, or late fees only. The form previews the split before saving.
- More than is owed is accepted and becomes rent credit; the form states how much. Deposit-only and late-fee-only payments cannot exceed what is owed for that part.
- The date received decides whether rent was on time. If it shows that a month with a charged, unpaid late fee was paid in time, the form offers to waive that fee, ticked by default, and the waived fee takes none of the payment.
- If an online payment is processing on the lease, the form warns with the amount and still allows saving.
- Void needs a reason. The payment stops counting, stays in the history marked void with date and reason, and any late fee waived with it is owed again. A payment can be voided once.
- No transaction fee on manual payments. Saving twice by accident (double click, retry) records one payment.
- A lease with any recorded payment, voided ones included, still cannot be deleted.

**Emails.** Receipt to every tenant on the lease (amount, method, date received, what it covered, remaining balance); a void notice with the same opt-out. If an email fails, the payment is still saved and the admin is told.

**Privacy.** Tenants on the lease see date, method, amount, what it covered, who paid, and void status with its reason. They never see the private note, the check number or which admin recorded it. The form says the void reason is visible to tenants.

**Data.** Manual payments are stored on the lease with their split; existing payments are not migrated. Older online payments show as "Online" with no payer. Firestore rules stay deny-all.

**Acceptance examples**
- Lease owes $1,500.00 rent; admin records a $1,500.00 check: balance is $0.00, history shows it, tenants are emailed.
- Lease owes a $75.00 late fee and $1,500.00 rent; admin records $1,500.00 cash as rent only: $75.00 is still owed.
- Rent due on the 1st, 5 grace days, fee charged on the 7th; on the 10th the admin records the full rent received on the 4th with the waive box ticked: nothing is owed.
- That check bounces and is voided: the rent and the late fee are owed again and the payment shows as void.
- Two roommates; one pays by card: both see the payment and who made it.

**Rollout.** No new secrets, Stripe settings or migrations.

**Assumptions.** Date received cannot be in the future or more than a year before the lease starts. A tenant who leaves the lease keeps their name on past payments but loses access to the history.

## Gate A
Approved: yes (2026-12-28), by the user in chat
Accepted preflight gaps: the two known end-to-end failures listed under Preflight

## Design pass
2026-12-28: https://claude.ai/artifact/Aqf9Nmfe5PYoqQNebJeKSS (private). 14 screen states at desktop and phone width; images in `design/`, decisions in `design-notes.md`.

## Preflight
Run 2026-12-28 on Windows. GitHub backend: `gh`.

| Check | Result |
| --- | --- |
| Commit and push | pass; `record-manual-payments` pushed |
| `gh` login with `repo` and `workflow` | pass |
| QA credentials (`.env.qa`) | pass; all four set, no trailing spaces, file untracked |
| Dev site | pass; `/signin` answers 200 |
| Playwright, `qa` project, browsers | pass |
| Dev deploy on `develop` | pass; last run 2026-10-22 succeeded |
| Lint | pass with `npx prettier --check . --end-of-line auto` and `npx eslint .`. Plain `npm run lint` fails on this machine only because Git checks files out with CRLF; CI runs it on Linux |
| Type check | pass after `npm ci` (the install was out of date) |
| Unit and handler tests | pass; 799 |
| End-to-end tests and build | build passes; 192 of 194 end-to-end tests pass. Two fail without any change of ours, see below |
| `npm run build` on its own | not possible here: this checkout's `.env` is blank. The end-to-end run builds the app with its own settings, and CI builds it too |
| `npm run check:server` | known Windows path bug (issue 119); CI runs it |
| New secrets or variables | none needed |

**End-to-end failures already on `develop`:**

- `payment.spec.ts:179` (refuses an amount above the balance): the test expects one month to be owed, but next month is payable from 7 days before the 1st. It also fails in CI on every branch until January 1. PR 200 contains the fix. If PR 200 has not merged when this change opens its PR into `develop`, make the same test fix here.
- `app-platform.spec.ts:144` (popup menu closes when focus leaves it): failed in the full run and in 3 of 4 reruns on this Windows machine; passes in CI on 2026-12-28. Cause not found. Judge it by CI.

**Overlap:** open PR 200 (`fix/autopay-audit-findings`) edits `autopayCharge.ts`, `email-templates.ts`, `bankPayments.ts` and their tests, which this change also touches. If it merges first, merge `origin/develop` into this branch before the review stage.

## Implementation notes

Differences from the design, on purpose:

- Task 6.1 asked for component tests of `RecordPaymentDialog`. Component tests here only render on the server, where the form's preview never runs, so the dialog is tested in the browser instead (`tests/e2e/specs/manual-payments.spec.ts`: split, waive box, field errors, 409 review, in-flight warning, failed save). `PaymentHistory` has component tests.
- The late-fee line of the void dialog names the month only when a payment waived more than one fee.
- With several leases on `/payment`, each history group also shows the lease's dates, because two leases can have the same address.
- "held" is left out of a lease's deposit line when nothing is held, as in the mockup.
- The contrast helper skips radio buttons and checkboxes: it was measuring their `value`, which is never drawn.

Local checks before shipping (2026-12-28): type check, ESLint and Prettier clean; 583 handler and 331 unit tests pass; e2e 207 pass, 1 fails (`app-platform.spec.ts:144`, the failure accepted at Gate A; CI decides). The e2e run was on the code after review round 2; CI runs it on the final code. `npm run build` alone needs environment values this machine lacks and `npm run check:server` has a Windows path bug (issue 119), so CI covers both.

## Review rounds
- Round 1 (2026-12-28): 0 blockers, 0 majors, 4 minors, 1 nit; all fixed. Same-moment older parts of one month are added up (a duplicate list key would have broken the page); a cleared date is no longer refilled with today; a retry with edited fields is refused instead of silently dropped; test added for a crashed autopay claim resumed across the metadata change; the waiver that outlives another voided payment is written down as intended.
- Round 2 (2026-12-28): 0 blockers, 2 majors, 4 minors, 1 nit; all fixed. Majors were missing tests: which leases' payments a tenant sees (ended lease, someone else's lease, former tenant), and the "No payments" scenarios on both pages. Minors: the waive choice is stored, so a retry that changes it is refused; edits made during a refused save get a new split; a save that fails after the form was closed shows a toast; both dialogs have an accessible description. Nit: one shared `sumCents`.
- Round 3 (2026-12-28): 0 blockers, 0 majors, 4 minors, 3 nits. Loop ends. Fixed: a history that cannot be read no longer takes the `/payment` page down; emails go out one at a time; "Waive" on a fee already waived with a payment makes it permanent; the "has changed" notice clears on the next save; tests for the void wording after credit was used and for a failed payer lookup. The finding that no waiver is offered when other money already paid the month late was wrong while no later rent is owed (now a test); once a later month takes the whole payment there is none, which is now written in the spec (rare; "Waive" covers it). Kept: "$0.00 held" stays hidden, as in the approved mockup.
- QA fixes, one round (2026-12-28): 0 blockers, 0 majors, 1 minor, 1 nit. Nit fixed (the tints are defined once). Minor: other `preset-tonal-*` badges in the app are grey for the same reason; outside this change, proposed as a separate task.

## Shipped to develop
- PR 203 (the change), merged as `057ec36`; PR 206 (QA fixes), merged as `529e8c4`. `tests`, `build_and_preview` and CodeQL passed on both, and both dev deploys succeeded.

## Out-of-scope observations
- Theme colour pairs fall back to grey app-wide (`preset-tonal-*`).
- The 401 and 404 pages are bare, unstyled text.
- Deleting a property that is already deleted answers 200.
- Tenants who never set a name all show as "New User", so "Paid by" cannot tell two of them apart.
- A server crash while saving shows the framework's "Internal Error" instead of the form's own message, as in the app's other forms.
- With many leases, the history on `/payment` sits far down the page.
- Seen once: a screenshot taken the moment the "recorded" toast appeared still showed the old history; a later load was right.

## QA report
Evidence: branch `qa-evidence/record-manual-payments`, folder `openspec/changes/record-manual-payments/qa/` (both full reports, cycle 2 screenshots). Screenshots showing street addresses of other dev properties were left out because the repository is public.

**Cycle 1** (`057ec36`): no failing scenario. It found four design deviations, all fixed in PR 206: grey warning boxes, grey "Void" badge, an icon and dashed box on the empty Payments page, and the amount error hidden while the date is also wrong.

**Cycle 2** (`529e8c4`, fresh agent): pass, no failing scenario and no design deviation.

- Passed: recording (split choices, credit, field errors, ended lease, retry, changed balance), voiding, access (tenant, signed out, direct database), history for admins and tenants, private details, lease and property delete rules, all top-level pages, warning colours in light and dark.
- Partly checked: receipt and void emails (sending reported no failure; nobody read one), history with card, autopay and check together (no such lease on dev), "Failure while saving" (the error was simulated in the browser).
- Not covered on dev: everything that needs the daily job (late fees, waivers, autopay after a check), completed Stripe payments (payer, method, fee, the "being processed" warning), a failing email, undated older amounts, the second tenant's own view, real phones. Automated tests cover the rules against fake Stripe and Firestore; the look on a real phone and real email delivery are covered by nothing.

The QA specs were run one file at a time. Afterwards they were renamed with number prefixes and `support.ts` got two small edits; they were not rerun in that form. Run them with `--workers=1`.

**Left on dev:** voided test payments cannot be removed by design, so properties named `qa-manual-*` remain: four from cycle 1, one from cycle 2 (three leases).

## Verification checklist for the human
Highest risk first. 1 to 5 need Stripe test payments, the daily job or an inbox; use emulators or a disposable dev lease, because the daily job charges and emails every dev tenant.

1. **Online payment still recorded.** Pay by test card and by test bank account on a shared lease. Expect the balance to drop once, and the history to show method, payer and fee, with no "Void" button.
2. **Autopay after a check.** Autopay on, rent due: record a check for everything owed, run the job. Expect no charge.
3. **Late fee waived.** After the job charged a fee, record the full rent with a date inside the grace period. Expect the waive box ticked and nothing owed. Void it: rent and fee owed again.
4. **Emails.** Record a check with a number and a note, email ticked, then void it. Expect one email per tenant each time from "Lehman Family LLC", without check number, note or admin name, and a working link.
5. **Bank payment processing.** Start a test bank payment, then open "Record payment". Expect a yellow warning with the amount, and saving still works.
6. **Real phone.** Record and void with the keyboard open, light and dark.

## Halted
(only if the run halted: stage, reason, evidence, next step for a human)

## Archive
Archived automatically on 2026-12-29 after the production release `5de16e5` ([workflow run](https://github.com/rhit-LEHMANCB/svelte-property-management/actions/runs/52558736461)). That marks this lifecycle complete.
