# Decisions

Decision log for the current product. Dates are decision dates. **Accepted** means current policy, **Implemented** means reflected in the code, **Deferred** means intentionally postponed, **Rejected** means intentionally excluded, and **Superseded** means replaced by a later entry. Operational procedures belong in the deployment and authentication documents.

The product is an anonymous student meal picker: browse a campus catalog, draw a meal, keep personal history on the device, and manage the catalog through a separate Admin workspace.

## Product and student app

### Anonymous student app — Accepted 2026-12-08; implemented 2026-12-13

Students use Decide, Explore, History and Settings without an account or session lookup. Public bootstrap, catalog and announcement requests use `credentials: 'omit'`. Decisions, meal snapshots, daily exclusions and campus preferences stay in IndexedDB; clearing history is school-scoped and atomic. Student account, community and cloud APIs were removed. Historical `auth_*`, favorite, rating, submission and meal rows remain; no table was dropped.

The product is a React/Vite PWA and TypeScript/Fastify API backed by PostgreSQL, with Drizzle migrations and Better Auth sessions for the Admin. School, profiles, catalog, permissions, analytics and audit are application-owned; provider identity never grants roles. Business records are authoritative, and append-only events retain only the snapshots needed for analytics and audit.

School-scoped foreign keys enforce ownership. School is immutable from a trusted `SCHOOL_ID`; the default campus is a same-school preference, and the time zone defaults to `Asia/Shanghai`. Public PWA caching excludes authentication, personal and Admin responses; media metadata lives in PostgreSQL while bytes sit behind `MediaStorage`. The Web/API platform replaced the Bistu-OSSDT-2026 Mini Program (baseline `upstream-baseline-2026-10-08` at `c04d0dc`) on 2026-11-01.

### Student shell and interface — Accepted 2026-10-09

Keep three destinations: Decide, Explore and History. Use compact bottom navigation below 960 CSS px and a 152px rail above it; the breakpoint fits the 720px content column plus rail and gutters. Use a compact campus context bar, system typography, semantic light/dark tokens, 24px icons, 44–48px targets, visible focus and reduced-motion support. Supply information stays honest, including when a draw is allowed outside known hours.

Student and Admin UIs share neutral surfaces and status colors per appearance. Six accents vary primary, hover and selected-container colors; the page canvas is declared in HTML so the initializer and CSS agree. Prefer layout over explanation: add copy only when placement cannot convey meaning.

Use `lucide-react` 1.54.0 (ISC) as the single icon family. Radix Select, Dialog and Toast (MIT) are the active primitives and leave styling with existing tokens. React Aria Components 1.22.0 (Apache-2.0) was rejected because a second primitive system adds migration cost without another current need. Native inputs remain field controls; no styled UI framework is adopted.

### Decision engine and scope — Accepted 2026-10-11

The primary job is helping a user decide what to eat next. Decide defaults to the current campus and all canteens; the canteen scope can be narrowed on demand. The shared engine applies availability, daily exclusions and recent-meal weights, then returns one result. Drawing, accepting and recording remain distinct. Filters use compact chips rather than checkbox-shaped controls.

Explore cannot silently alter scope; the user must select “从当前范围帮我选”. The handoff carries only the selected canteen. Search text is excluded. Availability and exclusions stay hard; recent meals stay a soft preference. Leaving Decide clears the scope.

Enabled offerings with unknown supply hours join the same pool as those currently serving (2026-12-09). Supply windows and closures still make an offering unavailable, and the public `available=true` filter requires confirmed availability. The Web rechecks the offering, scope, exclusions and hours on first confirmation using the device catalog, which also supports the action offline; there is no server acceptance or cloud decision record. A confirmed choice and a past meal stay independent of the current window.

`enabled` only means the catalog row and its parents are active. Draw eligibility additionally requires the selected scope, no daily exclusion and availability of `available` or `unknown`; confirmed on sale is only `available` and is what the public filter uses.

The decision reel decides once through the shared engine and animates only presentation; intermediate items create no draw request, event, acceptance or meal record, and the final item is the predetermined result. A short CSS/timer sequence avoids an animation dependency, and reduced motion or leaving the sheet cancels it.

The 2026-11-21 all-day pilot removed the time gate; the 2026-12-08 pilot restored confirmed supply at draw time, with unknown hours eligible as above.

### Device-local history and meals — Implemented 2026-10-28; local-only since 2026-12-13

MealLogs live in IndexedDB with their original snapshots, including a known price. A confirmed draw, a past meal from the catalog and a meal entered by name are supported. A manual meal needs no DecisionAcceptance; its source remains `manual`, and a picker shows active offerings or accepts a label and optional price when a dish is missing or archived. Only manual records may switch Offering. Daily exclusions cover Dishes and Stalls, stay device-local, expire by school local date and can be undone individually. History never syncs.

Device-local records carry an optional legacy `ownerUserId`. First paint shows only current-owner records plus unowned guest records; another legacy account's records never appear. Unowned manual `pending` records from older builds remain on the device but are neither displayed nor imported, because attribution cannot be proven. That boundary remains for legacy data.

`occurredAt` is wall time in the school IANA zone, defaulting to `Asia/Shanghai`. Reject future and nonexistent times; during a clock fold, require the offset. No lower age limit is added.

The former server correction policy was optimistic: an owner used `If-Match`, and only `manual` records could switch Offering. A changed time or Offering rebuilt the snapshot and resolved price from `price_history`; an absent match meant unknown. Deletion removed the linked `meal_logged` snapshot and receipt atomically without touching acceptance records. The local editor keeps the confirmed draw separate from a corrected record. The preview catalog stays deterministic and insert-only.

### Appearance, Settings and the draw sheet — Accepted 2026-12-13

Appearance (`system`, `light`, `dark`) and accent (`jade`, `ocean`, `iris`, `amber`, `rose`, `graphite`) are independent anonymous-capable local preferences. A synchronous prepaint script sets document appearance, accent and browser chrome color; system mode follows `prefers-color-scheme`. Components use one semantic token set, while status colors do not vary by accent. Six fixed palettes do not justify a runtime Material Color Utilities dependency; no Material components or wallpaper-derived colors are used.

Each accent is a complete light/dark scheme, changing background, surface, border, text, primary and focus roles together. Danger, warning and success keep their meaning. Light mode uses near-white surfaces (`#fafafa` / `#fff`) for every accent so the day theme reads as paper; dark mode keeps per-accent surfaces. Text sizes (`standard`, `larger`, `largest`) apply to semantic tokens; browser zoom stays independent.

The draw result is a real bottom sheet, not a dialog with a decorative handle. Base UI's `@base-ui/react` Drawer (MIT, React 19) provides swipe-to-dismiss, backdrop, Escape and focus behavior; the grabber is also a close button. Desktop keeps a centred dialog. The library is tree-shaken and added roughly 4 KB; no Vaul, Ionic or MUI is introduced.

Settings is a grouped list. History exports and imports versioned JSON with strict validation, preview, stable-ID dedupe and no overwrite; import is local only. Cache management clears only app-owned public caches and catalog snapshots, never history, theme or preferences. About reads the build revision and links to the README, source, GitHub Star and MIT attribution.

## Catalog and offerings

### Catalog, media and offering detail — Accepted 2026-10-10

School → Campus → Canteen → Floor → Stall is the ownership hierarchy. A Dish is a durable catalog asset sold through an Offering at a Stall. An Offering carries status, optional effective-dated weekly supply hours, date exceptions and a price mode. Prices are decimal strings with a currency. Mutable rows carry a revision ETag; writes and `schools.catalog_revision` updates share a transaction. Catalog records are archived, never physically deleted.

DishMedia holds general Dish imagery, OfferingMedia a dish as sold by one Stall, and StallMedia storefront or window wayfinding. Keep these as typed association tables; no polymorphic target. Store metadata in PostgreSQL and bytes outside it. Offering Dish and Stall parents cannot change after creation; Admin shows readable names and edits only the pricing mode with the existing revision ETag.

Offering detail shows dish, stall, location, price, supply status, variable-price notes and media, and may open a preserved snapshot when the current entry is unavailable. Community aggregates and 30-day meal counts were retired on 2026-12-13; public responses expose only catalog data.

Media upload is a bounded Admin flow: native input, no Uppy. Sharp 0.35.5 (Apache-2.0) verifies bytes and re-encodes images to metadata-stripped WebP at 1600px plus a 480px thumbnail with bounded limits. Associations store order, cover and alt text; removing one keeps shared bytes. Public reads serve only ready, linked media for the active school with a 60-second cache. Development bytes use `.local/media`; production storage is unconfigured and returns 503.

### Prices and photo menu prices — Accepted 2026-10-10; amended 2026-12-09

Every Offering is explicitly `fixed` or `variable`. The migration assigned `fixed` to all existing rows, including rows with no price, so gaps stayed visible until an Admin chose variable. Variable means “price to be confirmed on site”: no active or future fixed interval remains, while historical intervals are retained. Fixed Offerings keep an append-only `PriceHistory`.

Switching from fixed originally closed the active interval and cancelled future plans. That was superseded on 2026-12-08: direct and CSV edits preserve future plans and reject switching to variable while a plan exists. Data Quality reports a missing current price only for fixed Offerings.

An optional `pricingNote` carries a variable unit price such as `¥1.48/50克` through Admin CSV, public catalog and local snapshots. For the Longzihu batch, `valid_from` records when the quoted price takes effect, and the observation CSV preserves its collection date and source photo. A student announcement identifies the November 24, 2026 photo-menu prices. See the [batch report](data/henau-longzihu-canteen1-floor3-batch-report.md).

### Catalog authoring and CSV import — Accepted 2026-10-11

Normal entry starts from an existing Stall and creates Dish + Offering + an optional fixed price transactionally. Precise schedules and exceptions remain in advanced Offering controls. Chain or bakery Stalls may exist without invented SKU Offerings. Admin's header quick control edits the same local mode, accent and text-size preferences used by the rest of Web.

Import, template and export share one 13-column schema: `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled,pricingNote`, with `schemaVersion=1`. The 12-column header without the final column is accepted to preserve existing notes; other headers are rejected. Omitting the column preserves the current note, while an empty cell clears it. Only `variable` rows may carry a note and their price cell stays empty. Upload is limited to 2 MiB, 500 rows and 16 KiB per record. Preview is read-only. Commit reparses the digest and revision, preserves future price plans, increments the catalog revision once and writes audit events atomically. Export covers active authorized rows up to 2,000 items, excluding media, schedules, exceptions, users and grants.

Maintained `csv-parse` 7.0.3 and `csv-stringify` 6.9.0 (MIT) implement the contract; the synchronous parser suits the 2 MiB / 500-row cap. A route-scoped limit protects Admin media upload (5 per hour per client IP); `@fastify/rate-limit` 11.2.1 (MIT) supports Fastify 5. This is an operator workflow, not a synchronization API.

Admin uses MIT Radix Select, Popover and DropdownMenu for keyboard and dismissal behavior. React Bits is not copied because its Commons Clause is not plain MIT, and no searchable combobox is added while Select + pagination fits.

## Admin

### Admin workspace and RBAC — Accepted 2026-10-11

Admin is a separate routed app outside the student shell, gated by `GET /api/v1/me`. It is built for operations: dense native tables with server sort, row selection, an all-or-nothing bulk `PATCH /api/v1/admin/catalog/:resource`, keyboard control, side-drawer editors, cursor pagination through one `usePagedList` hook, and a persistent rail.

Catalog permissions, role bundles and grants belong to the Application, never provider identity. Access derives from the authenticated user plus code-owned `catalog.read` / `catalog.edit` permissions and a persisted school/campus/canteen/stall grant checked against the resource ancestry. No API or UI can grant privileges to its caller; `npm run admin:access` creates or maps an Access admin, and `revoke --grants` removes the mapping and live grants. Lists use scoped keyset cursors bound to filters, ordering and catalog revision.

A thin custom UI was selected for the six first-slice resources. React Admin 5.15.4 and Refine 5.0.12 are MIT and active, but their React Router adapters target v6/v7 while this app uses v8.4, and both add framework dependencies without backend authorization. TanStack Table 9.2.8 is MIT and supports React 19/server state, but was not added: ordering and filtering stay server-side, so its row models would be unused. Re-evaluate only if column pinning, virtualization or client grouping becomes necessary. Reviewed references: [React-admin List](https://marmelab.com/react-admin/List.html) and [Refine List](https://refine.dev/docs/ui-integrations/ant-design/components/basic-views/list/).

### Audit, Data Quality and operations — Accepted 2026-10-11

`admin_audit_events` is append-only in normal behavior and records actor, school, action, resource, hierarchy scope, request ID, time and bounded safe metadata. Reads require `catalog.audit.read` and are filtered to the principal's campus/canteen/stall scope. Mutations insert audit rows inside their transactions; failures roll back both, and If-Match retries or no-op media patches do not duplicate events. The trusted grant CLI stays outside the audit UI/API because there is no self-service grant endpoint.

Data Quality uses current school-scoped PostgreSQL facts and `catalog.read`; findings are not a score. It flags enabled Offerings with no valid price, Offerings below a disabled/archived parent, Offerings without OfferingMedia or DishMedia, active Stalls without StallMedia, and active Dishes with no enabled Offering under active parents. Missing schedules are not flagged because no universal schedule rule exists.

`npm run ops` provides bounded, school-filtered JSON inspection in a read-only transaction. It has no arbitrary SQL or generic mutation interface and avoids personal MealLog history. Normal writes stay in Admin domain operations.

### Admin authentication and Cloudflare Access — Accepted 2026-12-13

Admin has two independent entry modes that resolve the same application user, school scope and live catalog grant; the resolved user id is the audit actor. Password login under `/api/admin-auth/*` uses Better Auth 1.7.7 (MIT) sessions with `ADMIN_AUTH_SECRET` of at least 32 independent characters, the exact `BETTER_AUTH_URL` origin, HttpOnly Secure cookies and the same live-grant check; rotation invalidates sessions.

Cloudflare Access is verified by the API, not only at the edge. When `CF_ACCESS_ENABLED=true`, `jose` 6 (MIT, maintained by the JOSE specification author) verifies the `Cf-Access-Jwt-Assertion`: JWKS signature, issuer, audience, expiry/not-before and a required email claim. No cryptography is hand-rolled. Invalid configuration fails closed. `admin_access_identities` maps a verified email to one application user and school; a mapping alone grants nothing. Edge email headers never establish identity, and an invalid JWT cannot fall back to a password session.

`ADMIN_PASSWORD_AUTH_ENABLED` defaults to `true` while real Access login is validated. Access wins when a verified JWT is present; only a missing header may use the password fallback. Once verified, the flag can disable password routes. Public endpoints and static `/admin` stay outside application-layer protection.

The identity stack was chosen on 2026-10-09. Auth.js was rejected: its credentials provider delegates verification, does not persist users, and fits this Fastify flow poorly. Keycloak (Apache-2.0) and ZITADEL (AGPL-3.0) were rejected because each requires a separately operated identity service; use them only if a centralized IdP becomes a requirement. Better Auth Organization is not the School domain.

### Production Admin operations — Deferred 2026-12-13

`0.1.0` keeps the Admin application, Access JWT verification, password fallback, scoped RBAC and audit, but does not open production Admin operations. No operator identity is mapped, the Access application is not extended to the Admin API paths, and `ADMIN_PASSWORD_AUTH_ENABLED` stays `true`. This is a deliberate deferral, not a validated Access deployment. Do not provision an operator or treat the Admin routes as an authorization grant until path coverage and a real login, catalog read/write, audit and logout check pass.

## Platform and operations

### API contract, errors and permissions — Accepted 2026-11-01

Fastify TypeBox route schemas are the contract source. `docs/openapi.json` is generated from registered `/api/v1` routes; `npm run api:check` verifies deterministic output, unique operation IDs, tags and RFC 9457 error schemas. Raw API docs are disabled in production unless `API_DOCS_ENABLED=true`.

Routes throw `failure(status, code, detail)`; one Fastify error handler writes every RFC 9457 response. `code` is the stable client contract; `detail` is concise Simplified Chinese because the Web shows it. Unique/foreign-key violations become 409 `conflict`, and unexpected errors 500 `internal_error`. Transactions use `withTx`; `grantExists` and `allowed()` share-lock the grant row so a concurrent revoke waits. OpenAPI references one `Problem` component.

Web JSON requests share one small client for headers, RFC 9457 details, ETag and catalog-cache metadata. Domain modules keep explicit operations; no generic REST SDK is introduced. One formatter keeps variable, fixed and missing-price labels consistent. The client distinguishes `ApiError` from `TransportError`, and public catalog responses bind revision and content to one transaction snapshot.

### Deployment and releases — Implemented 2026-10-29

The deployable unit is two images from one multi-stage `Dockerfile`: `api` runs migrations before the server, and `web` is nginx serving the SPA and proxying `/api`. `compose.deploy.yaml` owns PostgreSQL and the app network; the host database stays in development `compose.yaml`. Production keeps HTTPS and origin checks, so `PUBLIC_URL` must be the exact public HTTPS origin. Media storage stays disabled until an object-storage adapter exists.

The web image caches hashed assets immutably, never caches `index.html` or `sw.js`, and keeps SPA fallback. The web container is pinned to `172.31.0.10`, and the API trusts only that exact proxy address. Trusting the whole Compose subnet would also trust the Docker gateway, allowing a client-supplied `X-Forwarded-For` to bypass rate limits.

The public pilot runs from Compose. The Tunnel ingress targets a loopback listener inside the Web container's network namespace, so `https://eat.ychub.xyz` stays the only public origin and that listener sees the direct connector peer, keeping per-client Admin login throttling. Former email checks were superseded on 2026-11-02. See [Docker deployment](deployment-docker.md) and [Cloudflare deployment](deployment-cloudflare.md).

The independent GitHub repository starts from the reviewed MVP tree in source commit `e4cd502582a0b5f008b0cf64d21d730839326964`. GitHub Actions reuses `npm ci` and `npm run check` on Node 24 for pull requests and `main`; the pre-push hook covers local verification, and deployment remains operator-managed. See [the GitHub workflow](github-workflow.md).

`npm run preview` builds the checkout, applies migrations, then starts API and Web together. It can terminate only a prior preview process recorded by this checkout and verified by PID, command and directory. Production cookies remain Secure; development uses Secure cookies when an exact HTTPS origin is configured, and Origin/CSRF checks stay enabled.

### PWA caches and device schema — Implemented 2026-12-13

IndexedDB schema v4 removes the unused anonymous `favorites` store while keeping `preferences`, `catalog`, `bootstrap`, `acceptances` and `meals`. Devices at v3 do not lose meals, preferences or valid decisions, and a blocked or failed upgrade is surfaced. Decisions marked `superseded` or `cancelled` more than 30 days ago are pruned; active and fulfilled decisions and all meal rows remain. The app requests `navigator.storage.persist()` automatically only after the first successful acceptance or meal write. Settings can retry an explicit request; concurrent requests share one browser call.

The service worker caches only complete public catalog JSON (`eat-public-catalog-v1`, NetworkFirst, 7 days / 36 entries). Admin, auth, private and media responses stay outside Cache Storage, and navigation fallback excludes `/api`, `/admin` and `/auth`. A Workbox-sourced response never overwrites the IndexedDB snapshot, which is written from one complete live revision. The previous media cache rule targeted a nonexistent path, so it is deleted on activation and `/api/v1/media/:id` is network-only.

### Campus facts and announcements — Accepted 2026-10-11

Campus facts live on the campus row: `address`, `overview`, `colleges`, `majors` and `guidance`. Colleges and majors are ordered string arrays so Admin edits one item per line without a join table; guidance holds only campus-specific rules. The public bootstrap exposes these fields, and Explore shows them in a collapsed `校区速查` panel. Empty arrays render nothing.

Announcements target one school-wide or campus scope, have an explicit enabled window, and include an optional approved internal route only. The app shows at most one active announcement and no empty surface. Dismissals are local under the announcement ID and revision; a revision change may show it again, and important announcements can be non-dismissible. This is not a CMS or notification system.

### Development and research environment — Accepted 2026-10-08

Keep one root AGENTS.md, one roadmap, one documentation index, one decisions file and temporary ExecPlans outside Git. Pin research repositories in `refs/manifest.yaml`; do not commit clones. Study mature products, then check existing dependencies and maintained libraries before adding a package. Record consequential decisions here rather than in a task log.

Development preview stays on loopback HTTP. Better Auth trusts only exact configured origins with Origin/CSRF checks. `dev:doctor` checks migrations/fixtures, preview/API/Web revisions and target, auth origins and Node/npm. The `/api/v1/runtime` diagnostic gains a non-production target fingerprint so local seeding and the live API can prove they reach the same database; it contains no URL, credentials or host details. No runtime service is added.

The canonical preview binds loopback; raw HTTP network IPs remain untrusted. `TRUSTED_PROXY_IPS` accepts exact IPs or CIDR ranges and defaults to none; Vite appends the connecting peer for API proxy requests. Admin sign-in applies per-IP and per-account limits; public GET routes are unthrottled.

On 2026-10-29 the design list was checked as Agent Skills; none contained a usable SKILL.md, and shadcn's skill is tied to its CLI and Tailwind registry while the app keeps semantic CSS, Radix and Lucide. Radix Colors, Fontsource, Rough.js and Simple Icons were rejected for contrast-regression risk, Chinese font rendering, geometry conflict and unused brand marks. Install a library only when it replaces a concrete gap.

## Cancelled / superseded

These designs are not current. They are kept with dates and reasons so the same ground is not reopened without new evidence.

- **Student accounts, email authentication and the LAN Admin alias (2026-10-09 → 2026-11-02 → 2026-12-13).** Better Auth email/password, verification, password reset, Nodemailer `10.0.16` (MIT-0) SMTP and Mailpit `v1.31.4` (MIT) were accepted on 2026-10-09 with a fail-closed dev-only seeder. They and the password-only Admin alias bound to one RFC1918 address were removed on 2026-11-02 when the product moved to HENAU-only sign-in. The remaining account surface was removed on 2026-12-13 because the app is anonymous. Historical `auth_*` rows remain.
- **HENAU OAuth (accepted 2026-11-02; paused 2026-12-08; removed 2026-12-13).** The Native Style contract used authorization code with mandatory `state`; the code was single-use and expired in five minutes. Better Auth used provider `henau` and subject `henau_openid`, the documented user × application mapping, without claiming global stability. A server-only adapter handled an undocumented `redirect_uri`, used POST userinfo with a Bearer token, and cleared tokens before persistence; no PKCE was documented. A required email was synthesized as a deterministic `@identity.invalid` identifier. HENAU established school identity only and never granted a role. Real provider E2E stayed pending approved credentials. Sign-in is gone because the app has no student identities.
- **Favorites (2026-10-10 → removed 2026-12-13).** Favorite v1 saved a concrete Offering, not DishFavorite, StallFavorite or a polymorphic target, unique per `(user_id, offering_id)` with composite school keys. Archived targets kept favorites but could not enter the pool. Anonymous favorites were school-scoped IndexedDB; account favorites used idempotent API import, and a favorites scope narrowed the catalog before availability, exclusions and recent-meal penalties. Removed with the anonymous product; v4 drops the store.
- **Ratings, comments and public reviews (2026-10-10 → removed 2026-12-13).** Rating was unique per user × Offering, independent from MealLog, optional and authenticated. Public detail showed only aggregates, never user identifiers or comments. Public text review was **Deferred** on 2026-10-11 until evidence showed ratings failed a concrete decision need; moderation, privacy and friction costs exceeded value, and comments stayed private. All were removed with the student account.
- **Sharing, custom pools and personal insights (removed 2026-11-01).** They were removed to focus the product on choosing and recording meals. Migration 0019 dropped the pool tables; MealLogs were unchanged. Owner-share links, same-school pool copy and any public gallery, search, comments or moderation went with them.
- **Cloud sync and student submissions/moderation (2026-10-11 → removed 2026-12-13).** The v1 kinds were `stall_wayfinding`, `offering_correction` and `product_feedback`, with explicit `stall_id` / `offering_id` references. Owners saw and withdrew only their own pending submissions; corrections were suggestions, never direct writes. Admin applied edits through catalog services before accepting, and promoted photos became public only after a scoped acceptance transaction. “已受理” meant accepted, not that every edit was applied. Submission endpoints and moderation were removed on 2026-12-13; announcements, scoped RBAC and audit remain.
- **All-day meal choice pilot (2026-11-21 → superseded 2026-12-08).** The time gate was temporarily removed, allowing enabled offerings outside supply schedules or without known hours. The 2026-12-08 pilot restored confirmed supply at draw time; the 2026-12-09 rule admits unknown hours while keeping known closures strict.
- **Rankings, leaderboards, public discovery and off-campus places (never implemented).** Not planned as of 2026-12-13. They would add public identity, moderation and data-quality burdens without serving the decision-first campus scope; the app stays within the configured school and campus catalog.
