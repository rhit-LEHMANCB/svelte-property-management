# Lifecycle: admin-finances

- Branch: `feat/admin-finances`
- Stage: **complete (archived automatically on 2026-12-30 after the production release `2633f74`)**
- Review round: 4 of 5 (exit: no blockers or majors)
- QA cycle: 2 of 3, passed
- QA fixes: #223, merged 2026-12-30 as `0ccfa2b`, all checks green
- Found by the user on dev after QA: older bank payments called "not available" although their fees were known, fixed in #225
- PR into `develop`: #222, merged 2026-12-30 as `437b2e9`, all checks green
- Started: 2026-12-30

## Interview summary
(confirmed by the user: yes, 2026-12-30)

**Goal.** Admins get one page, `/admin/finances`, that shows recurring rent, money collected (gross and net of Stripe's real fees), what is owed, and how each property is doing. Today this can only be pieced together lease by lease.

**In scope**
- **MRR:** the full monthly rent of every lease in effect today, paid or not. Late fees, deposits and upcoming leases are excluded.
- **MRR history:** the daily job saves one snapshot per month. History starts when this ships; earlier months show no value.
- **Collected by month:** chart and table of rent, late fees, deposit money kept and transaction fees paid by tenants. Gross is their sum; net is gross minus what Stripe actually charged.
- **Stripe fees:** the actual fee of each online payment is looked up in Stripe and stored, for new and past payments.
- **Outstanding:** total owed and how much is overdue, then each owing lease with its amount, oldest due date, days overdue and a link to its payments.
- **Per property:** occupied or vacant, monthly rent, gross and net collected in the selected range, and owed now.
- **Occupancy and deposits:** occupied vs vacant count, listed rent of vacant properties, total deposits held.
- **Range:** last 12 months (default), this year, and each earlier year with data. It affects collected figures and history; MRR, owed, occupancy and deposits are always as of now.
- **CSV:** one row per month of the selected range, with each category, gross, Stripe fees, net and MRR.
- A "Finances" entry in the admin navigation and a card on admin home.

**Out of scope.** Expenses and profit, Stripe refunds and dispute fees (the app does not record them today), per-payment export, tenant names in the export, custom date ranges, estimated MRR for past months, forecasts.

**Roles.** Admins only, for the page and the CSV, enforced on the server. Tenants are refused; signed-out users go to sign-in. No tenant-visible change.

**Data**
- `leases/{id}/recorded_invoices/{invoiceId}` gains the Stripe fee in cents. Written after the webhook records the payment; the daily job fills in any that are missing, which also backfills past payments.
- New server-only collection for monthly MRR snapshots, updated by each daily run, so a finished month keeps its last value.
- Firestore rules stay closed to clients. No migration.

**Behavior and edge cases**
- Money counts in the month it was received (Eastern time). Bank payments count on the day the tenant started them, as the app already dates them. Stripe's fee counts in the same month as its payment.
- Deposits received are never income. Deductions kept count in the month the settlement was recorded.
- Voided payments are excluded. Pending bank and autopay payments are not collected until they settle.
- Amounts with no recorded date are in no month; the page states their total.
- If some Stripe fees are not known yet, the page says for how many payments, so net is not read as final. A failed fee lookup never blocks recording a payment or fails the daily job.
- Rent payable but not yet due (the app's 7-day window) counts as owed, not overdue. Ended leases that still owe are listed.
- One unreadable lease is skipped with a visible warning instead of failing the page.
- No data: the page shows zeros and empty messages.

**Acceptance examples**
- WHEN two current leases rent for $1,000 and $1,500 and a third starts next month, THEN MRR is $2,500.
- WHEN December rent is paid on January 3, THEN it is in January's collected rent.
- WHEN a $1,000 card payment has a $30 transaction fee and Stripe charged $30.17, THEN gross is $1,030.00 and net is $999.83.
- WHEN a $1,200 deposit is paid and $200 of it is later kept, THEN only $200 is ever income.
- WHEN a tenant opens the page or the CSV address, THEN they are refused and get no figures.

**Rollout.** No new variables or secrets. The Stripe key in each environment must be able to read invoices, charges and balance transactions (a restricted key may need that added). Production fees are real only once Stripe live mode is on (#98).

**Assumptions.** Gross includes the transaction fees tenants pay, since Stripe's fee is taken out of that same money. A property counts as occupied when it has a current lease. Two current leases on one property both count toward MRR.

**Touches UI:** yes, so stage 2 includes a design pass.

## Gate A

Approved: yes, by the user, 2026-12-30 (proposal and design, including the merge into `develop`)
Accepted preflight gaps: the dev Stripe key's permission to read charges and balance transactions could not be checked

## Design pass

Made 2026-12-30: https://claude.ai/artifact/PHR5CEHddDhBVsEbxAYkoz (private). Reference images in `design/`, decisions in `design-notes.md`.

- Four tiles as of today, then a range row, two charts with tables, then Outstanding and Properties.
- The collected chart has two parts (Rent, Other income); the table has every category.
- Changed at Gate A on 2026-12-30, at the user's request: the MRR tile says "Rent charged, before fees", and Properties shows "Gross collected" and "Net collected" instead of "Collected".
- Months without a known Stripe fee or MRR snapshot say so and never show zero.

Deliberate deviations from the mockup, all from review:
- "Other income" is striped in the chart and its legend, so it is not told apart by color alone.
- Fees that Stripe does not have say "Not available" instead of "Not known yet", with their own notice.
- The note under the monthly table adds that what Stripe bills separately, such as invoicing fees, is not included.
- A month where only some Stripe fees are known says how many are missing (from QA cycle 1).
- The notice about fees to come follows the spec's wording ("will be lower once they are known"), not the mockup's.
- Phones use the desktop wording for vacant rent ("a month in vacant listed rent"); the phone mockup shortens it.
- The note under Properties says net does not include the fee "for N payments", without "yet".

## Preflight

Checked 2026-12-30. GitHub backend: `gh`.

| Check | Result |
| --- | --- |
| GitHub login (`repo`, `workflow`) | Pass |
| Commit and push to `origin` | Pass (this branch) |
| Playwright `qa` project and browsers | Pass |
| QA credentials in `.env.qa` (set, untracked) | Pass. Windows has no mode 600 |
| Dev deploy workflow on `develop` | Pass (last 3 runs) |
| ESLint, unit and handler tests | Pass |
| Prettier | Pass with `--end-of-line auto`; this checkout has CRLF line endings, CI does not |
| Type check | Pass with a placeholder `JOBS_SECRET`, which local `.env` lacks |
| Build | Fails with local `.env` (its `FB_PRIVATE_KEY` format); passes with throwaway values, as the e2e setup uses |
| Java and emulators | Pass (home and smoke e2e specs, 4 tests) |
| Secrets in the `develop` environment | Pass, no new ones needed |
| Dev Stripe key can read charges and balance transactions | Not checkable from here; the key is a GitHub secret |

## Review rounds
- Round 1 (2026-12-30): 0 blockers, 1 major, 6 minors, 1 nit. All 8 addressed. Major: no test for a bank payment that settles the next month; added. Partly rejected: the job's fee warning keeps its count, because the design asks for one, so a changed count can email admins again within the week; Stripe's own wording was removed from it and is only logged.
- Round 2 (2026-12-30): 0 blockers, 0 majors, 6 minors, 2 nits. All 8 fixed. This also settles the round 1 rejection: the warning keeps its count, and a different count no longer emails admins again. Specs updated with the fixes: fees that will never be known are worded separately, an unusable lease is named in the snapshot error, and fee lookups stop after 20 seconds.
- Round 3 (2026-12-30), the fixes from QA cycle 1 only: 0 blockers, 0 majors, 1 minor, 1 nit. Both fixed.
- Round 4 (2026-12-30), the fix for older bank payments (#225): 0 blockers, 0 majors, 1 minor, 2 nits. All 3 fixed. Minor: no test had two bank payments on one lease; added.

## Out-of-scope observations
(only QA observations outside this change's scope, to turn into issues at wrap-up; review findings are fixed, never listed here)

- Three existing e2e tests that press a key right after a menu or dialog opens fail most of the time on a Windows machine: "Escape dismisses a dialog without confirming" (`app-platform.spec.ts`), "Menu by keyboard" and "Menu state is exposed, and Escape returns focus" (`ui-accessibility.spec.ts`). Plain `develop` fails them the same way (15 of 18 repeats, 2026-12-30), and CI passes. Not caused by this change; the cause is not known.
- `npm run check:server` fails on Windows because of how it builds its path. It passes with the path corrected.
- The search boxes of the shared `DataList` show two clear buttons (seen on Finances and Users).
- The missing-fee count of a month and the note under Properties do not separate fees still to come from ones that are not available; only the notice does.
- The 401 page a tenant gets on an admin address is unstyled text.

## QA report
Cycle 1 (2026-12-30, commit `437b2e9`): no failing scenarios; everything that needs the daily job was not covered. A test card payment showed Stripe's real fee, so the dev key can read fees (the preflight gap is closed for dev). Fixed after it: "Show as a table" moved below the note and the totals fit one line on phones, as in the mockup; a month missing some fees says so; the CSV leaves unknown fees empty; the MRR note explains today's bar. The search, sort and paging controls it listed as a deviation are in `design-notes.md` as left out of the drawing.

Two independent runs. Cycle 1 on `437b2e9` had no failing scenario; the differences from the mockup and unclear spots it reported were fixed in #223. Cycle 2 on `0ccfa2b`: 32 scenarios passed, 0 failed, 25 could not be covered on dev.

| Area | Result | Evidence |
|---|---|---|
| Admin sees the page and card; tenant gets 401 on page and CSV; signed out goes to sign-in | pass | [page](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-default.png), [tenant](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-tenant.png) |
| MRR: current, upcoming, prorated and two leases on one property | pass | [tiles](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-current-and-upcoming-leases.png) |
| Real Stripe fee on a test card payment: $1,030.00 gross, $30.17 fee, $999.83 net | pass (paid in cycle 1, read again in cycle 2) | [property](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-net-per-property.png) |
| Fees that are missing or not available, per month and in total | pass | [collected](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-card-payment.png) |
| Check, voided check, deposit partly kept, one payment covering several things | pass | [deposit](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-deposit-partly-kept.png), [check](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-check-gross-equals-net.png) |
| Ranges and CSV, matching the page | pass | [2025](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-earlier-year.png) |
| Outstanding, vacancy, deposits held, rows adding up to the totals | pass | [outstanding](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-due-today.png), [vacant](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-vacant-property.png) |
| Chart by keyboard, tap and table | pass | [keyboard](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-chart-keyboard.png), [MRR table](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/finance-report-mrr-table.png) |
| Phone | pass | [phone](https://raw.githubusercontent.com/rhit-LEHMANCB/svelte-property-management/qa-evidence/admin-finances/openspec/changes/admin-finances/qa/screenshots/design-finances-data-phone.png) |
| Every top-level page, both roles, no console errors | pass | |
| Daily job: saving MRR, filling in past fees, its warnings | **not tested on dev** | automated tests |
| Bank and autopay fees, bank payment settling next month, late webhook redelivery | **not tested on dev** | automated tests |
| Tenant never gets a Stripe fee | pass in cycle 1; partial in cycle 2 (that tenant had no payment with a known fee) | automated test |
| Unreadable lease, undated amounts, deleted property, empty app | **not tested on dev** (cannot be created there) | automated tests |

**Compared with the approved mockup:** it matches apart from recorded differences. "Other income" is striped, missing fees are worded more precisely, and phones use the desktop wording for vacant rent. The lists have the app's usual search, sort and paging, which the design notes say were left out of the drawing.

Evidence: branch `qa-evidence/admin-finances` (not for merging).

Left on dev, because the app does not delete properties with payments: `qa-fin-1798612631334-card`, `qa-fin-1798612631334-vac` and `qa-fin-1798615845389-pay`, each with a lease and test accounts. They add $1,030.00 to December's gross and $2.00 owed.

## Verification checklist for the human
- [ ] **1. The daily job on dev** (high). The 2026-12-30 run saved the December MRR and looked up all 30 missing fees. Open `/admin/finances` on dev. Expect "History starts in December 2026", no notice about Stripe fees (it wrongly said 4 were not available until #225), and no new error or warning email.
- [ ] **2. Fees against Stripe** (high). In the Stripe test dashboard, compare the fee of one card, one bank and one autopay payment with the page. Expect the same cents.
- [ ] **3. The production Stripe key** (high). If it is a restricted key, give it read access to Invoices, Charges and Balance transactions. After the first daily run in production, expect known fees to appear and no "could not read what Stripe charged" email.
- [ ] **4. Tenant privacy** (medium). As a tenant whose card payment has a known fee, open `/payment`. Expect only the transaction fee the tenant paid, never Stripe's.
- [ ] **5. Month boundary** (medium). Start a bank payment at the end of a month and let it settle in the next. Expect nothing while it is processing, then the money in the month it was started.
- [ ] **6. Real phone and screen reader** (low). Tap the chart bars, scroll the monthly table sideways and listen to "Collected by month". Expect every value to be reachable.

## Halted
(only if the run halted: stage, reason, evidence, next step for a human)

## Archive
Archived automatically on 2026-12-30 after the production release `2633f74` ([workflow run](https://github.com/rhit-LEHMANCB/svelte-property-management/actions/runs/52777053879)). That marks this lifecycle complete.
