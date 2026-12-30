# Alert when the daily billing job does not run or finish

## Why

The billing job emails admins about its own errors and warnings, but it cannot report that it never ran or stopped partway. On a due date that means no autopay, no reminders and no late fees, with no sign of it outside Cloud Scheduler's logs (issue #211).

## What Changes

- A Google Cloud alert in each environment emails a chosen address when no scheduled run has succeeded for a day.
- A script, `npm run billing-alert`, creates or updates the alert. The address is passed to it and is not stored in the repository, which is public.
- The README explains the setup.

## Impact

- Affected specs: `billing-jobs`
- Affected code: `scripts/billing-alert.ts`, `scripts/billing-alert/`, `README.md`. The site itself does not change.
- Rollout: run the script once per project. Production is a manual step after release.
