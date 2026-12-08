# Stage 02 research ExecPlan

## Objective and boundaries

Produce evidence-backed Proposed architecture decisions for user approval. User-confirmed domain constraints are inputs, not proposals. No production architecture, dependency installation, database migrations, legacy removal, LICENSE/AppID changes, or takeover/ref changes.

## Starting state

- main: 252dfeca67cf8fe7600824514abe03314f08f539.
- Fixed baseline: c04d0dc6ffc00a7a00ece91f75de768d0e660593.
- REST archive: 32ffd270e150f529e991487276a6bcf52e713db1.
- Original checkout has an unstaged user change to project.config.json; keep its contents and ignored DevTools configurations intact.
- Research worktree: D:/AA_thing/eat-wishtoday-stage-02-research, branch docs/stage-02-research.

## Work and progress

- [x] Inspect current Git state and documents; create clean research worktree.
- [ ] A: domain, database, school boundaries, business records and events.
- [ ] B: backend, identity, authorization, API and API/database performance.
- [ ] C: Web/PWA, UI, accessibility and Web performance.
- [ ] D: source/license/activity inspection of a small reference set.
- [ ] Wait for all four read-only agents, cross-check sources and reconcile findings.
- [ ] Write one research report; update confirmed architecture, decision statuses, stage boundaries and documentation index.
- [ ] Validate npm run check, diff, reference pins/licenses and private-file exclusions; independent read-only review; fix blockers.
- [ ] Archive this plan; commit documents; check original dirty paths/content; local fast-forward; dry-run and push main.

## Evidence and acceptance

Primary official documentation and exact pinned source are evidence; distinguish verified facts, architectural inference and recommendations. Record access date/version and limitations. All new decisions stay Proposed; submitting documents to main is not architecture approval. Cover the user's 19 reporting requirements, every named domain entity, key failure scenarios, deferred choices and explicit approval gates. No measured performance claims without measurements.

## Rollback and stop conditions

Stop on unexpected Git/remote/dirty-file changes or failed authentication. Do not reset, clean, stash, rewrite history or delete refs. Correct committed documents through new commits. Keep upstream baseline tag and REST archive unchanged.
