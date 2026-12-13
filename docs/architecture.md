# Confirmed architecture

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

The diagram is an orientation aid; route schemas, domain modules, and deployment files remain the source of truth.

The current application is a TypeScript/Fastify modular API and React/Vite Web client backed by PostgreSQL. The Admin password service uses Better Auth sessions; application-owned school checks and scoped RBAC authorize Admin operations. Private browser state stays in IndexedDB/local presentation storage. Business records are authoritative, while analytics events are append-only snapshots. PostgreSQL stores media metadata and binary objects live in the configured media store.

## Product and domain boundaries

The student MVP prioritizes anonymous meal decisions, campus menu browsing, and device-local meal history. Student accounts, favorites, ratings, feedback, sharing, and cloud sync are outside the student Web experience. Retained historical rows in PostgreSQL are not exposed through a student API.

- The product is a mobile-first PWA with an independent API.
- One deployment serves one school by default, while the domain must support future multi-school hosting. Students select their campus on the device. Campus selection scopes the menu and draw, while Admin permissions use stored scope grants.
- School contains Campus, Canteen, Floor and Stall in that order. Administration must support creation, editing, sibling ordering and enable/disable for each resource level.
- Dish is a durable asset sold at multiple Stalls. The sales relationship must express current price, sale status, dates/times and stall-specific information. Price history must preserve historical facts. Stalls and dishes both need images, especially stall photos for wayfinding.
- Draw, acceptance and actual meal recording are different actions. Redraws are unlimited. Daily exclusions support Dish and Stall; recent meals may reduce weights but must not themselves exhaust candidates.
- Decide defaults to every canteen in the current campus. Explore filters stay local to Explore. The explicit canteen handoff carries only that canteen into Decide, and leaving Decide restores the default scope.
- The student Web keeps meal snapshots in IndexedDB, including a saved price when known. Students can record a decision, add a past meal from the catalog or enter its name, and edit or delete their local records. Settings clears this school's anonymous history and pending decisions in one transaction. Campus and daily exclusions have a separate reset. Prior account-owned records remain in storage outside anonymous History.
- Pools support official offerings/stalls, private off-campus places and custom text/food. Private and link sharing come first; a public community is later work. Private candidates must not be forced into official Stall/Dish records. Public promotion of private places requires moderation.
- Rankings may represent ratings, popularity, accepted choices, confirmed meals, trends or revisits. Administration chooses a defined ranking type, time range, resource scope, object type and visibility, not arbitrary algorithm formulas.
- Individual leaderboard participation is opt-in with anonymous, nickname or nonparticipating display. Personal analytics and administrator aggregates are separate; access to someone's full meal history requires a distinct audit permission if introduced.

## Approval boundary

New draws and first confirmations check the selected campus and canteen scope, active catalog, daily exclusions, and supply status at the time of the action. Enabled offerings with open or unknown hours qualify. The public API filter `available=true` requires confirmed availability. The student app rechecks the result against the latest catalog loaded on the device, including the saved menu offline. It rejects removed or unavailable offerings and saves the current eligible snapshot. Recording an already confirmed choice and entering a past meal are separate actions.

Decide accepts a canteen link from Explore when the canteen appears in the selected campus catalog, including when its offerings are currently unavailable. Changing campuses clears the scope. If a live catalog confirms that a linked canteen is absent, Decide clears the query and uses all canteens.

Development preview uses `npm run preview` against a dedicated synthetic database. Preview binds loopback by default. The public deployment targets `https://eat.ychub.xyz` through Cloudflare Tunnel. Admin mutations require the exact `BETTER_AUTH_URL` origin and the production password session uses Secure, HttpOnly cookies. Cloudflare Access is an additional entry policy; when enabled, the API verifies the Access JWT and maps its verified email to an application admin.

Student API JSON requests use `credentials: 'omit'`. Admin uses its own access gate and cookie namespace, with session and private responses marked `no-store`. Cloudflare Access takes precedence; password authentication remains an explicit fallback flag during rollout. Its provisioning command creates a school-bound application user and grant, and `scripts/grant-access-admin.mjs` maps an Access email to that user. The API resolves current permission and scope from the application database. See [credential operations](admin-credential-operations.md).

## API and runtime conventions

Fastify route schemas are the API contract source and generate `docs/openapi.json`; Admin Better Auth routes under `/api/admin-auth/*` are intentionally outside `/api/v1`. Public and Admin responses are explicit route DTOs. IDs are UUID strings in camelCase fields such as `schoolId` and `campusId`. Instants use offset-aware ISO timestamps; date-only fields use `YYYY-MM-DD` and are interpreted in the School IANA time zone. Price amounts are decimal strings paired with a currency. Mutable resources expose an integer `revision` and use quoted `ETag`/`If-Match` for optimistic concurrency. Growing lists use bounded `limit` and opaque `nextCursor`. Catalog lifecycle uses `enabled` plus nullable `archivedAt`; domain statuses remain specific to their resource. Web JSON calls use one thin request client for credentials, JSON headers, RFC 9457 detail extraction, ETags, and catalog-cache metadata; domain API modules keep explicit operations and DTOs.

`npm run preview` applies incremental migrations and starts API/Web under the owned launcher. This development host uses loopback binding; the API remains same-origin behind Vite, and `/admin` is the same Web app. Admin Better Auth trusts only the exact configured `BETTER_AUTH_URL` origin, keeps Origin/CSRF checks enabled, and uses Secure cookies when HTTPS is configured. Runtime/build identity and non-production DB fingerprint remain available for smoke checks. Vite allows only IP/localhost hosts plus the configured Auth hostname. Public HTTPS access is provided by the Docker Compose origin and Cloudflare Tunnel described in `docs/deployment-cloudflare.md`; the development preview is not exposed.

The runnable application is a React/Vite PWA, Fastify modular API, Drizzle migrations, and PostgreSQL. The student experience has no identity provider. Historical `auth_*`, favorite, rating and meal rows remain in PostgreSQL with their original constraints, but no student session, profile or cloud-history route reads them.

Admin uses the existing React/Radix/token stack with a desktop-first persistent operations rail that can collapse to a locally remembered icon rail, a command bar, and server-cursor tables; catalog pages keep domain-owned filters, actions and validation. Select, appearance Popover, and row ActionMenu use Radix primitives; the one student-app exit remains in the sidebar. Data Quality is computed from current PostgreSQL catalog state, scoped by `catalog.read`, and returns only explicit findings: active Offering without a current price, Offering below a disabled/archived parent, missing Offering/Dish image fallback, Stall without wayfinding media, and active Dish without an Offering under active parents. Missing schedules are not flagged because schedules are not universally required by the current contract. Audit reads require `catalog.audit.read`; school and campus/canteen/stall grant scope apply to each event. Admin write transactions insert safe audit summaries before commit, so audit failure rolls back the business mutation. Audit event metadata excludes raw bodies, secrets, and full-row snapshots.

Application authorization stays separate from Better Auth identity: School/Campus/RBAC are application-owned, provider identity grants no role, and catalog access requires a stored scoped grant. Current Admin supports Campus, Canteen, Floor, Stall, Dish, and Offering with scoped cursor pagination, archival, revision preconditions, append-only price history, effective-dated weekly schedules, date exceptions, and typed media associations. Catalog listing accepts a per-resource whitelist of `sort` keys (`-` for descending) and binds the sort into the keyset cursor; Offering rows include Dish/Stall/Canteen names and the current price. Bulk catalog edits are all-or-nothing, report every stale revision in a `412` problem, and bump the school catalog revision once. Offering availability is also readable as one aggregate first page of prices, schedules, and exceptions. Announcement queues use keyset cursors, and announcements can be archived while public listings exclude archived records. Admin provides desktop-first catalog workspaces, actionable school/scope-filtered Data Quality checks, and transaction-coupled append-only audit events; Offering Dish/Stall parent relations are immutable after creation and are shown with readable catalog names instead of editable UUID fields; grants remain ops-bootstrapped with no self-service grant UI. Fastify route schemas generate the checked OpenAPI contract. Production row-level security and object storage remain release-readiness work.

The student shell has a campus selector, a Settings shortcut, and labeled Decide, Explore and History links. The links sit at the bottom on phones, with a compact selected icon and safe-area padding, and move to a side rail on wide screens. Radix controls and native dialogs use shared semantic light/dark colors and explicit loading, empty, error and stale states. Student pages fetch public JSON and load History from IndexedDB. History can retry a local read separately from the catalog. The Web JSON client distinguishes RFC 9457 HTTP problems (`ApiError`) from fetch or response-body transport failures (`TransportError`), reports invalid successful JSON, retains HTTP status when error decoding fails, and lets aborts pass through. Admin checks its own session.

Appearance is stored locally and includes system/light/dark mode, three text sizes and six accent families. The light and dark schemes share neutral colors across accents. Accent tokens control primary actions, selection and focus. Status colors remain meaning-based. The startup script applies preferences before React, follows OS mode changes in system mode, and updates browser `color-scheme` and `theme-color`.

Student Offering detail reads the public school catalog record and its media. History can open a saved Offering snapshot when the current catalog record is unavailable. The student detail distinguishes loading, a failed read with unconfirmed availability, and a confirmed 404.

Catalog media metadata lives in PostgreSQL; image bytes stay behind `MediaStorage`. The implemented development adapter stores normalized WebP files under ignored `.local/media`; production storage is intentionally unconfigured and media writes/reads return service unavailable until a provider is selected. Typed `DishMedia`, `StallMedia`, and `OfferingMedia` links carry order, cover, and alt text. Offering detail prefers Offering images, falls back to Dish images, and shows Stall wayfinding images separately. Admin upload is limited to scoped catalog editors; removing a link preserves the shared Media record and bytes.

Public GET routes remain unthrottled; Admin sign-in applies its own per-IP and per-account limits. Rate-limit errors use the existing RFC 9457 response boundary. Fastify trusts no proxy by default; preview config may trust only explicit exact proxy IPs, and Vite appends the connecting peer before forwarding API calls.

Catalog menu import/export uses one school- and RBAC-scoped human-oriented CSV contract: `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled` (`schemaVersion=1`). Stall IDs provide stable identity; hierarchy names are checked as readable context. The server-generated template is grant-scoped and pre-fills hierarchy context; blank menu rows are ignored. UTF-8 BOM and spreadsheet-formula protection are used. Upload is limited to 2 MiB, 500 data rows, and 16 KiB per record. Preview is read-only; generated context-only rows with both Dish fields blank are ignored, while partly filled rows remain validation errors. Commit reparses the exact digest and revision under a transaction, preserves price history, increments catalog revision once, and writes per-Stall audit events atomically. Export includes active authorized rows and is capped at 2,000 items; media, schedules, exceptions, users, and grants are excluded.

Each `Offering` has `pricingMode` (`fixed` or `variable`). Missing current prices are Data Quality findings for fixed Offerings. Single, batch and CSV edits preserve historical intervals. Switching to variable closes the current interval after the operator resolves any future price plan.

Bootstrap and each public list response read the catalog revision and rows in one read-only `REPEATABLE READ` transaction, including all internal batches. List cursors bind the revision and evaluation time across requests. The student Web recalculates supply hours from schedules and refreshes prices on return to the foreground and every five minutes while visible and online. When it uses saved menu data, it identifies the snapshot and asks students to confirm prices and supply at the window.

Historical submission rows remain in PostgreSQL for fixture and data-retention purposes. Student submission routes and Admin moderation routes are removed; Admin announcements remain.

The student list, result and detail show the dish, stall, location and price. Current detail shows known supply status and includes window photos when present. Variable prices show `pricingNote` when supplied. Missing displayed prices say “价格待补”.

Announcements are school- or campus-scoped records with an enabled time window, revision, audit, optional internal CTA, and a `dismissible` flag. Decide and Explore show the active announcement collapsed and render no placeholder when none is active. Dismissal is local to the announcement ID and revision. New CTAs can target Explore, History, and Offering detail. Existing announcements with retired destinations display their text. Admin previews the edited fields. `npm run ops -- ... --json --school <uuid>` is a bounded read-only inspection CLI that requires an explicit school when multiple schools exist.

Ordinary menu maintenance starts from an existing Stall and creates Dish + Offering + optional fixed price transactionally. Precise supply schedules and date exceptions remain available in advanced Offering controls rather than the common entry path.

Device-local MealLog records keep their original snapshots. Owners can correct the occurred time, replace the Offering only for manually recorded meals, and delete a record; clearing history remains a school-scoped IndexedDB transaction. The anonymous Web does not synchronize this history to the server.

The synthetic preview catalog contains 135 catalog-fixture Offerings, 92 Dishes and 33 Stalls, alongside the base boundary fixture. Eighteen Offerings have school-local 17:00–23:00 schedules; half-open schedule intervals mean 22:59 is available and 23:00 is closed. The personal sample also includes two ratings, favorites, a corrected-time/unknown-price manual MealLog, and a historical Offering snapshot. These seeded personal rows are retained deterministic fixture coverage; the student Web does not read them. The fixture remains insert-only, so re-seeding adds missing rows without replacing developer-managed data.

Student typography uses semantic page, heading, card-title, body, secondary, label and price tokens over system fonts. Light and dark modes share neutral surfaces and six accent families with Admin and portal controls. The startup script reads local appearance and text size before the app loads. History uses a per-record action menu and confirms deletion. Historical detail retains the saved Offering snapshot when the live entry is unavailable.
## Development runtime and authentication

`npm run preview` loads `.env`, builds the Web bundle with production semantics (including Service Worker registration), applies incremental PostgreSQL migrations, and starts the API and Vite preview under one owned launcher. The API remains in its configured development environment. `PREVIEW_HOST` defaults to loopback. Setting it to `0.0.0.0` deliberately exposes anonymous development browsing on all interfaces; reachability is governed by host firewall, NAT, and network policy. Vite keeps strict port behavior and allows only IP/localhost hosts plus the exact host configured by `BETTER_AUTH_URL`.

The Admin service requires an exact `BETTER_AUTH_URL` origin and keeps Origin/CSRF checks enabled. Development uses the localhost preview origin; the public pilot uses `https://eat.ychub.xyz`. Production requires HTTPS and rejects HTTP/loopback origins. Student reads carry no session.

The public runtime diagnostic returns Web/API build identity and a short hash of the database target only in development. It contains no URL, credentials, host name, or filesystem path. `npm run dev:doctor` checks package runtime versions, local environment shape, local DB/migrations/fixture, listener binding, preview revision/target agreement, configured HTTPS Admin origin reachability, and the exact Admin origin without printing secrets.

Development services are PostgreSQL in Compose. PostgreSQL keeps a named volume and loopback-only port. No new proxy, database, or deployment service is introduced.
