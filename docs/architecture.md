# Architecture

The running system is a React/Vite PWA and a TypeScript/Fastify modular API backed by PostgreSQL. The Admin is the same Web app under `/admin`. This page describes the current implementation; superseded product plans and the reasons behind accepted choices are in [decisions](decisions.md).

## Runtime

```mermaid
flowchart TB
  B["Browser / installed PWA"] -->|HTTPS| CF["Cloudflare edge"]
  ADM["Admin browser"] -->|"HTTPS /admin"| AC["Cloudflare Access"]
  AC --> CF
  CF -->|Tunnel| W["nginx web"]
  W -->|"/api/*"| A["Fastify API"]
  W -->|"built assets"| CF
  A --> DB[("PostgreSQL")]
  A --> MEDIA["MediaStorage"]
  A --> BA["Better Auth"]
  A --> LOG["append-only events"]
```

The diagram is an orientation aid; route schemas, domain modules and deployment files remain the source of truth.

The Web client keeps private browser state in IndexedDB and reads public JSON from the API. PostgreSQL stores the catalog, accounts, audit and media metadata. Binary media objects sit behind the `MediaStorage` boundary described below.

## Domain model

School → Campus → Canteen → Floor → Stall. A Dish is a durable catalog asset sold through an Offering at a Stall. An Offering carries status, optional effective-dated weekly supply hours and date exceptions, and a price mode:

- `fixed` Offerings keep a `PriceHistory` of effective intervals.
- `variable` Offerings carry an optional `pricingNote`, such as a unit price.

Prices are decimal strings paired with a currency. Dishes, Stalls and Offerings can have typed media links with order, cover flag and alt text. Announcements are school- or campus-scoped records with an enabled time window, revision, audit event and optional internal call to action.

Historical `auth_*`, favorite, rating, submission and meal rows remain in PostgreSQL, but no student route reads them.

## Student app

The student shell has a campus selector, a Settings shortcut, and Decide, Explore and History navigation. Phones show a bottom navigation with safe-area padding; wide screens show a side rail. Student pages read public JSON and load History from IndexedDB. History can retry a local read separately from the catalog.

Draw results use a Base UI Drawer bottom sheet on phones: swipe down, the grabber, the backdrop and Escape all close it. Desktop renders the same content as a centred dialog.

### Decide and availability

Decide draws a weighted random meal from the selected campus, optionally narrowed to one canteen. Redraws are unlimited. Daily exclusions cover Dishes and Stalls; recent meals only reduce weight and never exhaust the candidate pool.

An Offering is **enabled** when its own row and every catalog parent are enabled and not archived. It is **draw-eligible** when it is enabled, inside the selected school, campus and canteen scope, not excluded for the local day, and its supply status is `available` or `unknown`. It is **confirmed on sale** only when the schedule and exceptions evaluate to `available`. The public `available=true` filter uses confirmed availability, so it can return fewer rows than the draw pool; `enabled` alone never claims current sale.

Acceptance, correction and recording are device-local. The Web app rechecks the result against the latest catalog on the device, including a saved menu offline, and rejects a removed, disabled, excluded or known-closed Offering. No server acceptance endpoint or cloud decision/meal record exists. Recording an already confirmed choice and adding a past meal remain separate actions.

### Explore and detail

Explore searches the campus menu and shows continuous prices and stall locations. The detail view shows dish, stall, location, price, known supply status, variable-price notes and window photos when present. Missing displayed prices read “价格待补”. A saved Offering snapshot remains openable when the current catalog entry is unavailable; the view distinguishes loading, a failed read with unconfirmed availability, and a confirmed 404.

Public bootstrap and list responses read the catalog revision and rows in one read-only `REPEATABLE READ` transaction. List cursors bind the revision and evaluation time across requests. The Web app recalculates supply hours from schedules, refreshes prices when the page returns to the foreground, and refreshes every five minutes while visible and online. When it falls back to saved menu data, it identifies the snapshot and asks students to confirm price and supply at the window.

### Device-local history

Meal records live in IndexedDB with their original snapshots, including a known price. Students can record a confirmed draw, add a past meal from the catalog or by name, correct the time, edit or delete a record, and clear this school's history in one transaction. Only manually recorded meals can switch to another Offering. History never syncs to the server.

History can be exported and imported as versioned JSON with strict size and schema validation, a preview, stable-ID dedupe and no overwrite. Import is local only.

### Offline, storage and updates

IndexedDB schema v4 keeps `preferences`, `catalog`, `bootstrap`, `acceptances` and `meals`. The upgrade removes the unused `favorites` store, prunes decisions superseded or cancelled more than 30 days ago, and preserves active decisions, meals and preferences. The client shares one connection, closes it when another tab needs an upgrade, fails a blocked upgrade after a short grace period, and requests persistent storage after the first successful meal or acceptance write.

The service worker caches only complete public catalog JSON, bounded to seven days and 36 entries. Media, Admin, auth and private responses stay outside Cache Storage, and navigation fallback excludes `/api`, `/admin` and `/auth`. A new service worker activates immediately; local data survives releases.

### Appearance

Appearance is local and offers system, light or dark mode, three text sizes and six accent families. Light and dark share neutral surfaces; accent tokens control primary actions, selection and focus, while status colors stay meaning-based. A startup script applies preferences before React loads and updates browser `color-scheme` and `theme-color`, following OS changes in system mode.

Settings is a grouped list. Cache management refreshes the catalog and clears only app-owned public caches and catalog snapshots; it never clears history, theme or preferences. About shows the real build revision and links to the README, source, GitHub Star and the retained MIT attribution.

## Admin

The Admin is a desktop-first operations workspace in the same React app: a persistent rail that collapses to a locally remembered icon rail, a command bar, and server-cursor tables. Catalog pages keep domain-owned filters, actions and validation.

### Catalog operations

Admin manages Campus, Canteen, Floor, Stall, Dish and Offering with scoped cursor pagination, archival, revision preconditions, append-only price history, effective-dated weekly schedules, date exceptions and typed media. List endpoints accept a per-resource whitelist of `sort` keys; the sort is bound into the keyset cursor, and Offering rows include Dish, Stall and Canteen names plus the current price.

Offering availability is readable as one aggregate page of prices, schedules and exceptions. Bulk catalog edits are all-or-nothing, report every stale revision in a `412` problem and bump the school catalog revision once. Offering Dish/Stall parent relations are immutable after creation and display readable names instead of editable UUIDs.

Menu CSV import and export use one school- and grant-scoped contract with `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled,pricingNote`. The 13-column header is canonical; the 12-column form that omits the final `pricingNote` column is accepted so an import can preserve existing notes. Omitting the column preserves the current note, an empty cell clears it, and only `variable` rows may carry one; their price cell stays empty. Any other header is rejected. Stall IDs provide stable identity; hierarchy names are readable context. Upload is limited to 2 MiB, 500 data rows and 16 KiB per record, and protects against spreadsheet formulas. Preview is read-only. Commit reparses the exact digest and revision under a transaction, preserves price history, increments the catalog revision once and writes per-Stall audit events atomically. Export includes active authorized rows and is capped at 2,000 items; media, schedules, exceptions, users and grants are excluded.

Data Quality is computed from current PostgreSQL catalog state, scoped by `catalog.read`. It reports active Offerings without a current fixed price, Offerings below a disabled or archived parent, missing Offering/Dish image fallbacks, Stalls without wayfinding media, and active Dishes without an Offering under active parents. Missing schedules are not flagged.

### Audit and announcements

Audit reads require `catalog.audit.read`, and school and campus/canteen/stall grant scope apply to each event. Admin write transactions insert safe audit summaries before commit, so an audit failure rolls back the business mutation. Event metadata excludes raw bodies, secrets and full-row snapshots.

Announcement queues use keyset cursors; announcements can be archived, and public listings exclude archived records. Decide and Explore show an active announcement collapsed and render nothing when none is active. Dismissal is local to the announcement ID and revision. Admin previews edited announcement fields.

`npm run ops -- ... --json --school <uuid>` is a bounded read-only inspection CLI that requires an explicit school when multiple schools exist.

### Authentication and authorization

Students have no identity provider. Admin uses one of two independent entry modes:

- **Cloudflare Access** for the public deployment. When `CF_ACCESS_ENABLED=true`, the API verifies `Cf-Access-Jwt-Assertion` with `jose` against the team JWKS, including issuer, audience, expiry and not-before, and requires an email claim. A verified email authorizes an admin only through `admin_access_identities` mapped to an active application user with a live grant. Edge email headers never establish identity.
- **Password login** under `/api/admin-auth/*`, using Better Auth sessions. It stays available while `ADMIN_PASSWORD_AUTH_ENABLED=true`.

Access takes precedence: a present but invalid Access JWT is rejected even when a valid password cookie exists, and misconfigured Access never falls back. A missing Access JWT may use password login while the flag is enabled. Both modes resolve the same application user, school scope and catalog grant; the resolved user id is the audit actor. Access management is documented in [Admin credential operations](admin-credential-operations.md).

Admin mutations require the exact `BETTER_AUTH_URL` origin and the `Sec-Fetch-Site` check. Password sessions use HttpOnly Secure cookies. `/api/admin-access/session` returns `204` for an authorized principal, `401` without a valid identity, and `403` for a valid identity without a mapping or live grant; these responses use `no-store`. Application authorization is independent of provider identity: School, scoped RBAC and grants live in the application database. Grants are created by operations commands; there is no self-service grant UI.

PostgreSQL row-level security is not enabled; authorization is enforced by the API. See [authentication](authentication.md) for the entry policy and environment variables.

## API conventions

Fastify route schemas are the contract source and generate `docs/openapi.json`; `npm run api:check` enforces freshness. Public and Admin responses are explicit route DTOs. IDs are UUID strings in camelCase fields such as `schoolId`; instants use offset-aware ISO timestamps; date-only fields use `YYYY-MM-DD` in the School IANA time zone. Mutable resources expose an integer `revision` and use quoted `ETag`/`If-Match` for optimistic concurrency. Growing lists use bounded `limit` and an opaque `nextCursor`. Catalog lifecycle uses `enabled` plus nullable `archivedAt`, while domain statuses stay specific to their resource.

Errors use RFC 9457 problem responses. The Web JSON client distinguishes HTTP problems (`ApiError`) from fetch or response-body transport failures (`TransportError`), reports invalid successful JSON, retains HTTP status when error decoding fails, and passes aborts through. Student JSON requests for public bootstrap, catalog and announcements use `credentials: 'omit'`. Admin responses are private and marked `no-store`, and Admin uses its own cookie namespace.

Public GET routes are unthrottled. Admin sign-in applies per-IP and per-account limits. Fastify trusts no proxy by default; preview configuration may trust only explicit proxy IPs, and Vite appends the connecting peer before forwarding API calls.

## Media

Media metadata lives in PostgreSQL; image bytes stay behind `MediaStorage`. The development adapter stores normalized WebP files under ignored `.local/media`. A production provider is not configured, so media writes and reads return `503` until one is selected.

Admin upload is limited to scoped catalog editors. Removing a link preserves the shared Media record and bytes. Offering detail prefers Offering images, falls back to Dish images, and shows Stall wayfinding images separately.

## Deployment and development

Production uses Docker Compose with nginx, PostgreSQL and a Cloudflare Tunnel profile; see [Docker deployment](deployment-docker.md) and [Cloudflare deployment](deployment-cloudflare.md). The nginx listener for the Tunnel connector sits inside the Web container's network namespace, so per-client Admin login throttling sees the direct peer.

`npm run preview` loads `.env`, builds the Web bundle with production semantics including service-worker registration, applies incremental migrations, and starts the API and Vite preview under one owned launcher. `PREVIEW_HOST` defaults to loopback; setting it to `0.0.0.0` deliberately exposes anonymous development browsing on all interfaces. Vite keeps strict port behavior and allows only IP/localhost hosts plus the exact `BETTER_AUTH_URL` host.

The public runtime diagnostic returns Web/API build identity and a short hash of the database target only in development; it contains no URL, credentials, host name or filesystem path. `npm run dev:doctor` checks runtime versions, environment shape, the local database and migrations, listener binding, preview revision agreement and the configured Admin origin without printing secrets.

## Not in the current implementation

There is no student identity, account, favorite, rating, review, submission, sharing or cloud-history surface. Public discovery, rankings and off-campus places are not planned.
