# Evolve 2.0 | Instructions for Codex

These instructions apply throughout jakeb7757/evolve. Read `IMPLEMENTATION_PLAN.md` and inspect the current checkout before editing. Jake owns product decisions and merges.

## A pull request is the decision boundary

Jake grants standing authorization to create task branches, implement the assigned scope, run local checks, stage relevant files, make commits, push the task branch to origin, and open or update its GitHub pull request. Do these without requesting permission at each step. Use several coherent commits when useful. One reviewable outcome belongs in one PR.

- When asked to start or continue the plan, take the first unfinished, unblocked PR in sequence unless Jake specifies another. Consult GitHub and the actual code to determine progress. Check for an existing PR before creating a duplicate.
- Make routine reversible decisions yourself. Mention consequential choices and tradeoffs in the PR. Keep the scope tight. Skip separate planning PRs, per-commit approvals and mandatory decision records.
- Open the PR, inspect its diff and checks, fix in-scope failures, then stop and give Jake the PR URL. Do not start another PR while awaiting review. Address requested revisions on the same branch and PR. Never treat silence, a green build or an approval as a merge.
- Jake merges. Do not merge, approve your own PR, enable auto-merge, stack dependent branches or proceed to the next PR without Jake's direction. On a later request to continue, verify the previous PR actually merged. A closed, unmerged PR needs disposition.
- The standing authorization excludes production changes, releases, tags, new paid resources, destructive data operations, changing repository protections and publishing real user records. Escalate only the affected action if it becomes necessary. Preserve unrelated work.

## Every change belongs on a task branch

Use `master` for the existing Django release line and `v2` for 2.0 integration. Treat both as protected even if GitHub does not enforce protection. Never edit, commit, or push changes directly on either. All work, including documentation, tests, dependency changes and quick fixes, goes on a task branch.

Run a successful `git pull --ff-only origin <base>` on the correct base immediately before EVERY new branch is created. This includes setup, replacement branches and worktrees. Fetch alone, a recent pull, a fresh clone, or an IDE's automatic synchronization never satisfies this rule. Do not implicitly create tracking branches via checkout, switch or worktree shortcuts.

## Start a branch

1. Check `git status --short --branch`, `git remote -v`, local and remote branches, `gh auth status` and open PRs. Verify origin is Jake's Evolve repository. Inspect deployment triggers where available. If a push would deploy to production, resolve that before pushing. Never discard, include or silently stash someone else's work.
2. Start from a clean checkout with the intended base already present locally. If the base exists only remotely, use a separate clean single-branch clone checked out at that existing base. If it is missing remotely, follow the one-time setup below. Never branch from a detached HEAD or another task.
3. Run this Bash sequence with a unique task name. Stop on any failure. The equality check prevents carrying local-only commits into the new branch.

```bash
set -e
base=v2
task=feat/v2-01-station-map
test -z "$(git status --porcelain)"
git switch --no-guess "$base"
git pull --ff-only origin "$base"
test "$(git rev-parse HEAD)" = "$(git rev-parse "origin/$base")"
git switch -c "$task"
```

If the pull fails or the base diverges, diagnose it. Never bypass the pull, reset the base, force-push, or create a branch from stale code. Repeat the full sequence after recovery. Recheck the current branch before editing and committing.

## One-time setup when v2 does not exist

Only when both local and remote `v2` are absent, create the integration pointer from clean, freshly pulled `master`. The only permitted initial push to `v2` publishes the exact unchanged `master` commit. Verify the remote branch is still absent before publishing. Do not overwrite an existing branch.

```bash
set -e
test -z "$(git status --porcelain)"
git switch --no-guess master
git pull --ff-only origin master
test "$(git rev-parse HEAD)" = "$(git rev-parse origin/master)"
git switch -c v2
git push --set-upstream origin v2
```

Now run the full task-branch sequence, including a new pull of `v2`. If Jake supplied these documents outside Git, read them there and copy them into the repository root only on the first task branch. Include them in PR 01. Preserve any existing instructions and reconcile conflicts before replacing files.

## Finish a PR

- Review `git diff` and `git status`. Stage explicit paths, inspect `git diff --cached` and run `git diff --cached --check`. Never commit secrets, private location logs, local databases, generated builds or unrelated changes.
- Commit with descriptive messages. Confirm the current task branch and the intended base. Review `git diff origin/v2...HEAD` and the commit list. Push with `git push --set-upstream origin "$task"`. Never rewrite published history.
- Use `gh pr create --base v2 --head "$task" --title "..." --body-file <prepared-file>` or equivalent. Verify the base, head, changed files and URL. Reuse an existing PR when applicable. Monitor available checks and report anything still pending or blocked. If credentials or tooling block delivery, preserve commits and report the exact step remaining. Never claim a push or PR succeeded without verification.
- Include the outcome, how Jake can try it, commands and results, screenshots for visible changes when possible, migration or rollback impact, limitations and the decision requested. Report failed or skipped checks honestly. Use a draft if a material issue remains.

## Engineering rules

- Build SvelteKit and TypeScript directly. Keep Django runnable for v1 while v2 develops. Preserve useful Python logic and fixtures. Avoid a temporary Django API.
- Drizzle owns the v2 schema and migrations. Python uses psycopg against that schema. Keep development databases isolated from v1 and production. Use migrations and test them against disposable PostgreSQL with PostGIS.
- Keep private data local to the application. Public ATProto publication requires explicit opt-in. Use synthetic accounts and fixtures for testing. Never log credentials, precise driver locations or private trip histories.
- Run relevant checks for each change. Cover success, failure and regression cases. Use real browser verification for map behavior and mobile layouts. Document repeatable commands when introducing tooling. Keep CI independent of private API keys.
- Prefer working increments. Avoid unrelated refactors and speculative services. Keep startup instructions current. Record progress through merged PRs and their evidence.
