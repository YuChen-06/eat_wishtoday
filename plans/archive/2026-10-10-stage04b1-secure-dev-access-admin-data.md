# Stage 04B.1 — Secure Dev Access & Admin Data Operations

## Goal

Provide a direct, interface-bound development preview, prepare an HTTPS Tailnet auth route without replacing existing services, protect unlisted CustomPool endpoints, and ship one bounded catalog CSV import/export flow with actionable Admin UX.

## Verified starting point

- Local `main`, `origin/main`, and GitLab `refs/heads/main` were `72ead2bfe06e981cd7843080b812ba777b5269c5`; worktree was clean.
- Synthetic preview uses PostgreSQL `eat_stage03_dev` through the healthy `eat-wishtoday-stage03-postgres-1` container; Mailpit is healthy on loopback.
- Canonical preview originally listened on `127.0.0.1:58366`; Web and API runtime identity matched `72ead2bfe06e`.
- `172.28.218.59` belongs to `ens1f3`, the default-route interface. Host-side route exists, but a remote client route is unverified. Tailnet `<private-address>` belongs to `tailscale0` and is selected for direct preview.
- Existing Tailscale Serve maps HTTPS `/` to `127.0.0.1:18080`, and TCP 8317 to a different local service. The current account cannot run `sudo tailscale serve`; no Serve settings were changed.
- Four synthetic manual QA passwords were rotated through the guarded Better Auth workflow. `.local/dev-accounts.json` remains ignored, mode `0600`; roles/scopes remain school Admin and editor at stall `00000000-0000-4000-8000-000000000300`. Use `npm run dev:accounts -- --show` to display local credentials; password values are intentionally excluded from this plan.

## Decisions

- Direct anonymous preview binds only the selected Tailnet IP. It does not bind `0.0.0.0` and does not trust an HTTP auth origin.
- HTTPS Auth origin is exact: `https://preview.example.invalid`. The existing port-443 service remains untouched. Enabling this route needs one operator command after preview is running: `sudo tailscale serve --bg --https=8443 http://<private-address>:58366`.
- Fastify trusts only exact loopback proxy address `127.0.0.1` when explicitly configured. Vite adds the connecting peer to `X-Forwarded-For`; arbitrary headers are not trusted directly.
- `@fastify/rate-limit` 11.2.1 (MIT) runs with Fastify 5.12.5. Only shared pool read (120/minute) and draw (30/minute) routes use in-memory per-client buckets. Global rate limiting and Redis are not added. Current release/license checked from [npm](https://www.npmjs.com/package/@fastify/rate-limit) and plugin source; integration/E2E gates pass.
- `csv-parse` 7.0.3 and `csv-stringify` 6.9.0 (MIT) are used on the server. Syntax parsing and escaping stay in maintained libraries; limits are 2 MiB, 500 input rows, and 16 KiB per record. Invalid UTF-8/CSV and all three limits have integration coverage. The low cap makes bounded synchronous parsing suitable; CSV library stream support was checked.
- CSV v1 headers: `schemaVersion,stallId,dishKey,dishName,enabled,price,currency`. Stable Dish identity is school-scoped `canonicalKey`; Offering identity is school + Stall + Dish. Stall hierarchy must already exist. Price blank preserves an existing price; for a new Offering it leaves price unset and warns if enabled.
- Preview is read-only. Commit reparses the same bytes, checks SHA-256 digest and school catalog revision (`If-Match`), revalidates scope, then changes Dish/Offering/current Price in one transaction. Price change closes the prior interval and starts the next at one identical timestamp. Audit rows commit in that transaction, one bounded event per changed Stall scope. Unchanged retry writes neither revision nor audit event.
- Export includes only active hierarchy rows visible to `catalog.read`, and uses the same stable columns. It caps at 2,000 rows. It does not export archived records, IDs outside the declared Stall key, or private/admin/media data.
- Keep current Admin stack. Do not install React-admin, Refine, Appsmith, or a table framework.
- Scope review found that a Stall-scoped CSV could rename a school-shared Dish referenced by an Offering outside the import's Stall set. Preview now returns a row-level error for that rename; school-scope imports remain allowed. A regression test covers it.
- Follow-up review fixed three import edge cases: a changed current price is rejected when a future price interval exists; resource locks are acquired before the school revision compare-and-swap, in the same order as catalog mutations; and exported text beginning with spreadsheet formula characters is prefixed to prevent formula execution. A concurrent duplicate commit returns one success and one conflict, never a duplicate Offering.

## Focused OSS Admin review

Official docs reviewed on 2026-10-10:

- [React-admin List](https://marmelab.com/react-admin/List.html) and [Datagrid](https://marmelab.com/react-admin/Datagrid.html): list page keeps title/actions, filters, table and pagination together; selection is explicit and drives bulk actions; row click/detail behavior is configurable.
- [Refine List (Ant Design integration)](https://refine.dev/docs/ui-integrations/ant-design/components/basic-views/list/) and its linked table/filter/cursor-pagination docs: data provider owns server filters/sorters/pagination; resource context should remain visible; bulk mutation remains a separate action.
- [Appsmith Table](https://docs.appsmith.com/reference/widgets/table): recommends server-side pagination for larger datasets and supports row selection and explicit row actions.

Applied interaction findings:

1. Keep first-level navigation grouped by work (`目录维护`, `数据质量`, `操作日志`, `菜单导入 / 导出`), not one item per table.
2. Keep current school/section context and the principal action in the top command area.
3. Keep catalog order/filtering server-owned; preserve cursor semantics and filters in API calls.
4. Keep row-level edit actions separate from row navigation; do not make destructive actions the row click.
5. Show import diff and row/field errors before a separate explicit commit control.
6. Make quality findings link to the already-filtered catalog workflow.
7. Keep audit chronological, filterable, and detail-on-demand; import appears as a batch with counts, not a raw request body.
8. Only add bulk selection when there is a real bounded operation; no client-only cross-page selection is introduced.

## Work and validation

- [x] Confirm repository, DB/services, current preview identity and interface ownership.
- [x] Fix preview launcher readiness/smoke URL to use configured `PREVIEW_HOST`; retain PID/CWD ownership check.
- [x] Bind local preview to `<private-address>:58366`; host-side runtime/bootstrap/catalog smoke returned 200 with matching Web/API identity.
- [x] Add exact configured Tailnet origin and secure cookies when an HTTPS origin is configured; Origin/CSRF checks remain enabled. Raw HTTP IP auth was rejected (400).
- [x] Rotate the four manual QA passwords; do not report password content.
- [x] Add route-scoped share view/draw limits and RFC 9457 429 responses; tests cover 30/min draw limit, `Retry-After`, independent client IP, ignored spoofed `X-Forwarded-For`, 120/min invalid lookup limit, and unaffected bootstrap.
- [x] Add bounded CSV preview/commit/export endpoints and Admin page; generated OpenAPI comes from Fastify route definitions.
- [x] Integration tests cover Chinese text, quoted comma/newline, read-only preview, create, unchanged re-import, changed price history, future-price overlap rejection, concurrent duplicate commit, duplicate row, out-of-scope Stall, scoped permission, audit event, formula-safe export, and export.
- [x] Actual authenticated Chromium login with rotated school Admin; reviewed screenshots at 1280, 1440, and 1920 plus populated import screen. Images are local ignored artifacts in `.local/stage04b1-shots/`.
- [x] Run `npm ci`, `npm run check`, `npm run typecheck`, `npm test` (24 files / 99 tests), `npm run build`, `npm run test:e2e` (69 passed / 1 skipped: unavailable WebKit), `npm run api:check -w @eat/api`, and `git diff --check` after the import review fixes. `npm audit` and `npm audit --omit=dev` both report four moderate findings through the existing `drizzle-kit -> @esbuild-kit/* -> esbuild` chain; no forced downgrade was applied.
- [x] Review Admin Chromium screenshots at 1280 (catalog/import), 1440 (data quality), and 1920 (audit); fixed audit filter grid specificity so all five filters stay in one desktop row. Screenshot files remain ignored under `.local/stage04b1-shots/`.
- [x] Run `npm run preview` on merged main; canonical preview rebuilt, migrated and restarted with API revision `760b1198b524`. `npm run preview:smoke`, root, bootstrap, catalog list, and a listed Offering detail returned 200; anonymous Admin returned 401. Web HTML and API runtime both identify `760b1198b524`.
- [ ] Enable Tailnet HTTPS Serve and smoke Auth/Admin/PWA after an operator with host privilege runs the exact command above.
- [ ] Retry the authenticated browser Rating action and complete HTTPS Auth/Admin/PWA smoke after Tailnet HTTPS is enabled. Rating create/update conditions are covered by API integration tests; the pending item is manual browser verification.
- [x] Ponytail review completed; three import safety/concurrency findings were fixed and covered by regression tests. The code checkpoint was fast-forwarded and pushed to GitLab `origin/main` as `760b1198b524`; this archived plan is a documentation-only closeout follow-up.

## Deferred / unknown

- The current user cannot update Tailscale Serve configuration without sudo. HTTPS login, session, Admin, and PWA against the actual Tailnet hostname remain unverified until the operator command runs.
- Host-side Tailnet request succeeded. A second physical/client device was not available for direct connectivity verification; client command is `curl -i http://<private-address>:58366/api/v1/runtime`.
- Raw HTTP remains anonymous-only. HENAU, production storage/email, real mobile/accessibility QA, and production capacity are outside this checkpoint.
- `npm audit --omit=dev` still reports four moderate advisories through the existing `drizzle-kit -> @esbuild-kit/* -> esbuild` development-tool chain. The suggested forced fix downgrades `drizzle-kit` to a breaking old release; this pre-existing deferred item was not changed in this product checkpoint.

## Next product checkpoint

Stage 04D should separate `Submission -> moderation -> official catalog contribution` from public textual Reviews and their report/hide/restore/author edit-delete lifecycle. Keep Rating aggregates, MealLog activity, and ranking/trend metrics as separate sources and definitions. Public off-campus Places/community discovery remains a separate accepted design decision; private `CustomCandidate` is not that model.
