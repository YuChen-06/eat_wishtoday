# GitHub workflow

`origin` is `https://github.com/YuChen-06/eat_wishtoday.git`. Keep `main`
runnable. Start each change from `origin/main` in an independent worktree on a
short-lived `feat/*`, `fix/*`, `refactor/*`, `docs/*`, or `chore/*` branch.

## Review and integration

Use Node 24 and run `npm ci`. Enable the tracked pre-push hook once per clone
with `git config core.hooksPath .githooks`. Run `npm run check` before review.
For API or UI behavior changes, also run `npm test` and the affected
`npm run test:e2e` specs with the prerequisites in the [README](../README.md).

Review the staged changes, push the topic branch, and open a pull request
targeting `main`. Include local test results and any migration or rollout
implications. The [Check workflow](../.github/workflows/check.yml) runs `npm run check`, a
production build, the PostgreSQL integration suite and core Chromium E2E
(including real Admin password sign-in and sign-out) for pull requests targeting
`main` and on pushes to `main`. Confirm the required
Check job passes on the current pull request, resolve review feedback, and
merge through GitHub. Update local `main` with
`git pull --ff-only origin main`.

## Manual release and rollback

An operator approves the exact `main` commit after confirming its Check run,
local test evidence and rollback target. Record the approved and previously
deployed revisions. Before migrations, back up the data and verify whether the
previous application revision can use the upgraded schema.

Use the [Docker](deployment-docker.md) and [Cloudflare](deployment-cloudflare.md)
runbooks. Build from the approved checkout with `BUILD_REVISION` set to the
approved SHA. Verify `/api/v1/runtime` and the Web page's `build-revision` meta
tag. GitHub Actions runs verification only. Deployment requires separate
operator approval.

For a code rollback, branch from `origin/main`, revert the release commit and
submit the revert through the same checks and review. For urgent service
recovery, follow the Docker rollback procedure with the previous known-good
revision, checking schema compatibility before restoring images or data.
