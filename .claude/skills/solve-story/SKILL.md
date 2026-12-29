---
name: solve-story
description: Run a small fix or story (a GitHub issue, or a short list of problems the user names) from code to a production PR without the OpenSpec interview and proposal gate - implement on a branch from develop, open a PR, independent code review (max 3 rounds), merge to develop, independent agent-run Playwright QA on the dev site, and a production PR with a QA report for a human to verify and merge. Use when the user says "solve story", "solve-story", "solve issue N end to end", or asks for a lighter dev lifecycle for a small change. For a new feature that needs an interview and an approved proposal, use dev-lifecycle; for one bug that should stop at an open PR into develop, use fix-issue.
allowed-tools: Bash(openspec:*), Bash(gh:*), Bash(git:*), Bash(npm:*), Bash(npx:*), mcp__github__get_me, mcp__github__create_pull_request, mcp__github__update_pull_request, mcp__github__pull_request_read, mcp__github__merge_pull_request, mcp__github__actions_list, mcp__github__actions_run_trigger, mcp__github__issue_read, mcp__github__issue_write
metadata:
  version: "1.0"
---

A lighter `dev-lifecycle` for small fixes and stories: no interview, no proposal approval and no Gate A. The user's request to solve the story authorizes every stage up to the production PR. What "done" means comes from the story itself (the GitHub issue, or the user's words).

Read `.claude/skills/dev-lifecycle/SKILL.md` once for the shared rules, the GitHub backend table, waiting under MCP and the halt procedure. Everything there applies unless this file says otherwise. Its references (`reviewer-prompt.md`, `qa-guide.md`, `qa-report-template.md`) are reused as described below.

## Which skill

| Situation | Skill |
| --- | --- |
| One bug; stop at an open PR into `develop` | `fix-issue` |
| Small story or a few related fixes; carry through dev QA to a production PR | `solve-story` |
| New feature, UI design, data model change, or open product questions | `dev-lifecycle` |

If the story turns out to need a Firestore data migration, a security rule change, or a product decision with real trade-offs, stop and recommend `dev-lifecycle`.

## Shape of a run

```
1 Understand ─► 2 Implement ─► 3 PR + review (≤3) ─► 4 Merge to develop ─► 5 QA on dev (independent)
                                                                                     │
                                              6 Production PR + QA report ──► GATE (human merges)
```

Stages 1 to 6 run without stopping for questions. Ask only in stage 1, and only when the story leaves a decision that is genuinely the user's. Otherwise pick the sensible default and write it in the PR.

## Rules that hold in every stage

- **Never merge to `production` and never deploy to it.** A human does that.
- The request authorizes: a branch and PR for this story, merging that PR (and its QA-spec PR) into `develop` once review and CI pass, QA against the dev site, and the production PR. Nothing else: no unrelated merges, no force-push, no other branches.
- **QA touches the dev environment only**: https://lehman-realty-dev.web.app, Firebase project `lehman-realty-dev`, Stripe test mode. Never production URLs, project ids or credentials. Local tests use the fakes or the emulators (`demo-lehman-realty`), never a real project.
- **Do not run the daily billing job on dev** (`POST /api/jobs/daily`) as part of QA. It charges fees and autopay and emails every dev tenant. Cover it with handler tests, and list what only a real run can prove as a human test.
- **Never print or commit secrets.** QA credentials come from the gitignored `.env.qa`; in a fresh worktree, copy it from the main checkout (first entry of `git worktree list`). Trim trailing spaces when reading the values. `gcloud scheduler jobs list/describe` prints `JOBS_SECRET` in the headers, so select fields with `--format`.
- Follow `CLAUDE.md` ("Lehman Family LLC" in anything a customer or tenant reads).
- **State lives in the PR description**, in a `## Lifecycle` section (stage, review round n of 3, QA cycle n of 3, findings rejected and why), updated with `gh pr edit` at the end of every stage. Before the PR exists, keep it in the session.
- Use the repo's Node (`.nvmrc`, currently 22).
- Never edit the working tree or switch branches while the e2e suite or a reviewer is using it.

## Stages

### 1. Understand

Read the story (`gh issue view <n>`, or the user's words) and the code it names. Check open issues for duplicates or related work. `git fetch origin` and branch from the current `origin/develop` (`fix/<slug>` or `feat/<slug>`). Write the acceptance criteria as a short list of WHEN / THEN checks; review and QA use them. Capture the **before** behavior when the story is about results or output (it goes in the PR).

### 2. Implement

Write tests with the change, and for a bug see the test fail first:

- pure logic: `tests/unit`
- server routes, `load` functions, the daily job and the Stripe webhook: `tests/handlers`, with the fake Firestore and Stripe in `tests/helpers`
- anything that needs a browser: `tests/e2e/specs`

Before leaving this stage these must pass locally: `npm run lint`, `npm run check`, `npm test`, `npm run build`, `npm run check:server`, and `npm run test:e2e` for a change the browser or webhook specs cover (needs Java). `build` and `check` need a `.env` with every variable from `.env.example`. On Windows with `core.autocrlf=true`, `npm run lint` flags every CRLF file; use `npx prettier --check --end-of-line auto .` and `npx eslint .` instead. Commit in small logical commits.

**Specs.** If the change alters behavior that `openspec/specs/` describes, add a small change folder `openspec/changes/<slug>/` (`.openspec.yaml`, `proposal.md`, delta specs, `tasks.md` with every task ticked) and run `openspec validate <slug> --strict`. `openspec-archive.yml` syncs it into the main specs after the production merge; an unticked task means it is skipped. For a fix that only restores specified behavior, say in the PR that the specs are unaffected. No interview and no proposal approval. Update `README.md` and `docs/` where they describe what changed.

### 3. PR and review loop, max 3 rounds

Push and open a PR into `develop` (pass `--base develop --head <branch>`) that links the story (`Fixes #n` when there is an issue), lists the acceptance criteria, shows before and after where it applies, names known gaps, and ends with the attribution line the harness gives.

Follow `dev-lifecycle` stage 4 with `references/reviewer-prompt.md`: a **new** `Explore` agent on `sonnet` each round, never resumed, given only the diff, the rubric, and as "intended behavior" the story text, the acceptance criteria and the change folder if there is one. Correct the prompt's stack line from `openspec/config.yaml` if it is out of date. Fix every finding, minors and nits included, or record in the Lifecycle section why not. Re-run the local checks and push. Exit when a round has no blockers or majors, after fixing that round's smaller findings. Still open after round 3: halt.

### 4. Merge to develop

`develop` requires the `tests` and `build_and_preview` checks. Wait for both (`gh pr checks --watch`, in the background). Fix and retry up to 2 times; a behavior-changing fix gets one more review round (counts toward the 3). Merge with a plain merge commit (`gh pr merge --merge`). Never `--admin`. Refused or blocked: halt.

### 5. QA on the dev site, independent

Wait for the `firebase-hosting-merge.yml` run on the merge commit to succeed (retry once, then halt as a deploy problem) and check that the dev site answers.

Start a **new** QA agent (`general-purpose`, `sonnet`) with only: the dev URL, the story text and acceptance criteria (and delta specs, if written), and `.claude/skills/dev-lifecycle/references/qa-guide.md`. Not the diff, review notes or your reasoning. Tell it the daily job is off limits. Its specs go under `tests/qa/<slug>/` and its screenshots under a scratch folder (not the repo). It returns a report in the format of `qa-report-template.md`, with recommended human tests.

Triage as in `dev-lifecycle` stage 6: `app bug` → fix branch, stages 2 to 4 with one review round, fresh QA (cycle +1); `test bug` → fresh QA agent (cycle +1); `environment` → halt. At most 3 QA cycles.

Passing specs worth keeping are committed to `tests/qa/<slug>/` in a follow-up PR into `develop`, merged under the same authorization once CI passes.

### 6. Production PR and the human gate

1. Push screenshots (compressed, about 200 KB each at most, no credentials or email addresses visible) to a throwaway branch `qa-evidence/<slug>` and link them from the report. Do not merge it.
2. Open a PR with `--base production --head develop` (`develop` is the default branch, so omitting `--base` targets the wrong one): the story link, change summary, review history, QA report with screenshots, and a **human verification checklist** ranked by risk: the QA agent's recommended tests, plus production-only risks (environment variables, Stripe webhook events and live mode, Cloud Scheduler, domains). If an open production PR already exists, update it instead. If `develop` holds other unreleased work, list it in the PR.
3. Notify the user (`PushNotification`, if available). End the run.

The human reviews, tests and merges. Do not merge, deploy or delete the evidence branch. When the user returns after the merge: confirm the production deploy, check that `openspec-archive.yml` archived the change folder if there was one, file issues for observations outside the story, and delete `qa-evidence/<slug>`.

## Halt

As in `dev-lifecycle`: stop, push work in progress (no force-push), record HALTED, the stage, the reason, evidence and the next human step in the PR's Lifecycle section (or a draft PR or issue if none exists), notify, and end the run.
