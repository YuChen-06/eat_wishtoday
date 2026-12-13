# Decisions

Statuses: **Accepted** means current project policy. **Deferred** means intentionally postponed. **Rejected** means intentionally excluded.

## 2026-11-01 — Legacy mini program removed — Accepted

The project started from the Bistu-OSSDT-2026/eat-what-today WeChat Mini Program (historical baseline tag upstream-baseline-2026-10-08 at c04d0dc). The Web/API platform replaced it and removed `miniprogram/`, `cloudfunctions/`, their typings, checks, DevTools helper, and the archived REST experiment branch.

## 2026-12-08 — GitHub verification and manual releases — Accepted

The independent GitHub repository starts from the reviewed MVP tree in source commit `e4cd502582a0b5f008b0cf64d21d730839326964`. GitHub Actions reuses `npm ci` and `npm run check` on Node 24 for pull requests targeting `main` and pushes to `main`. The pre-push hook covers local verification. Deployment remains operator-managed. See [the GitHub workflow](github-workflow.md).

## 2026-10-08 — Minimal research and agent harness — Accepted

Keep one root AGENTS.md, one roadmap, one documentation index, one decisions file and temporary ExecPlans. Pin research repositories in refs/manifest.yaml; do not commit clones.

## Current application foundations — Accepted

The runnable product is a React/Vite Web client and TypeScript/Fastify API backed by PostgreSQL, with Better Auth sessions and Drizzle migrations. School, profiles, catalog, permissions, analytics, and audit remain application-owned; provider identity never grants roles. Business records are authoritative, and append-only events retain only the snapshots needed for analytics and audit.

School-scoped foreign keys and explicit typed references enforce ownership. Public PWA caching excludes authentication, personal, and Admin responses. Anonymous private state remains in IndexedDB. Media metadata lives in PostgreSQL while image bytes use the `MediaStorage` boundary. Migration history stays incremental through development; release baseline/squash is a production-readiness decision.

## Identity and authentication — Accepted 2026-10-09; email/password superseded 2026-11-02

Use Better Auth `1.7.7` (MIT) with its Drizzle adapter (`@better-auth/drizzle-adapter`), PostgreSQL identity/account/session tables, verified email/password, and application-owned profile/authorization. Current stack meets published peers: Node 24, PostgreSQL/`pg` 8, Drizzle 0.45, drizzle-kit 0.31, React 19. Official Fastify integration uses the Fetch handler and trusted origins; email verification and recovery are built in. Enable session revocation on password reset. Production email credentials remain deployment configuration; development uses Mailpit and must never expose verification/reset tokens. Superseded 2026-11-02: password login, verification mail, and Mailpit are removed; see the HENAU-only entry below.

Manual browser QA accounts remain development-only. Provision through Better Auth signup and verification, rotate via authenticated password change, and store generated credentials only in ignored owner-only `.local` storage. The seeder fails closed unless the exact known synthetic database/schools, explicit development mode, opt-in, and localhost trusted origin are present; it never creates HENAU identities or modifies production auth policy.

Auth.js was not selected: its credentials provider delegates credential verification, does not persist users, and is a poor fit for this Fastify email/password flow; Auth.js now points users to Better Auth. Keycloak/ZITADEL would add a separately operated identity service; use them only if centralized IdP becomes a requirement. Keycloak is Apache-2.0; ZITADEL is AGPL-3.0. Better Auth Generic OAuth supports OIDC discovery, authorization code, PKCE, verified provider subject mapping, and profile mapping, leaving school SSO as a future adapter. Better Auth Organization is not the School domain. HENAU school OAuth was adopted as the only provider on 2026-11-02.

Nodemailer `10.0.16` (MIT-0; Node >=20) sends generic SMTP mail; Mailpit `v1.31.4` (MIT) is development-only. Superseded 2026-11-02: neither package remains a dependency. Sources: [Better Auth Fastify](https://better-auth.com/docs/integrations/fastify), [Drizzle](https://better-auth.com/docs/adapters/drizzle), [Generic OAuth](https://better-auth.com/docs/plugins/generic-oauth).

School is immutable application profile data, set from trusted single-school `SCHOOL_ID`; default campus is a same-school preference. Anonymous meal/favorite import is explicit and idempotent; local meals deduplicate by stable local meal ID. A set cloud default campus wins over local campus selection; daily exclusions remain device-local and are not uploaded. No unknown IndexedDB data is uploaded. Favorites remain owner-scoped and school-bound.

## HENAU Native Style login — Accepted mock-contract mapping

The user-supplied HENAU official manual confirms Native Style `henauapi_login`: authorization GET `https://oauth.henau.edu.cn/oauth2_qr_connect/login` with `client_id`, `redirect_uri`, `response_type=code`, `scope=henauapi_login`, and mandatory application `state`; callback returns `code` and `state`; code is single-use and expires in five minutes. The registered callback must use the approved HTTPS host. Token exchange is a form-encoded POST to `/oauth2_server/open_access_token` with `client_id`, `client_secret`, `code`, and `grant_type=authorization_code`; response includes `access_token`, `expires_in=7200`, `henau_openid`, and `scope`. Userinfo is a POST to `/oauth2_server/open_userinfo` with Bearer access token. Documented basic fields are `henau_openid`, `user_name`, `user_number`, `user_section`, and `user_status`; `id`/`name` are compatibility aliases. Optional fields require additional approval and are not requested.

For this HENAU application, Better Auth provider ID is `henau` and account subject is only `henau_openid`, the documented unique user × application mapping. It is not asserted globally stable across HENAU AppIDs; no OIDC `sub`/ID Token is inferred from the documented Native Style payload. Better Auth 1.7.7's default token exchange adds an undocumented `redirect_uri`, so the adapter supplies the minimum custom form POST with exactly `client_id`, `client_secret`, `code`, and `grant_type`; it validates access token, positive expiry and token `henau_openid`. Default userinfo is GET, so the adapter also uses a narrow server-only POST/Bearer fetcher and requires token subject to equal userinfo subject. PKCE parameters are not documented; the provider sets `pkce:false` and relies on Better Auth's signed/DB-backed, short-lived, browser-bound, consumed-on-callback state. No refresh behavior is configured. HENAU access/refresh/ID tokens are cleared before account persistence after userinfo succeeds.

Better Auth requires an email to create an OAuth user, while the documented HENAU profile has none. HENAU accounts therefore receive a deterministic SHA-256 opaque `@identity.invalid` local identifier with `emailVerified=false`; it exists only inside the auth tables and is not part of the public profile API. Application principal access accepts a valid session with a linked `henau` account, while unverified credential-only accounts remain blocked. HENAU subject establishes school identity source; it does not set email verification or any role. The configured trusted `SCHOOL_ID` supplies school assignment. HENAU login was optional at this point and anonymous browsing remains available. Superseded 2026-11-02: HENAU is now the only sign-in method. Real provider E2E remains pending approved client credentials/callback host; mock-contract tests do not establish production authorization behavior.

`henauapi_base`/`henauapi_userinfo` (WeChat Web), MP login, CAS, and SAML are not part of this provider. Directory (`getsecname`, `getsecinfo`), academic/data, and message/SMS APIs remain separate future connectors; login never calls them.

## First catalog Admin — scoped Application RBAC; thin custom UI

Catalog permissions, role bundles, and revocable grants belong to the Application, never to provider identity. Catalog API access derives from the authenticated Application User plus code-owned `catalog.read` / `catalog.edit` permissions and a persisted school/campus/canteen/stall grant whose scope is checked against the resource's real ancestry. No API or UI can grant privileges to its caller; the operator bootstrap command grants an existing HENAU-linked account by user id. Mutable catalog rows use revision ETags; writes and `schools.catalog_revision` updates share a transaction. Catalog lists use scoped, bounded keyset cursors tied to resource, user, filters, ordering and school catalog revision. Catalog records are archived, never physically deleted.

Admin OSS review selected a thin custom UI for six first-slice resources. React Admin 5.15.4 and Refine 5.0.12 are MIT and active but their current React Router adapters target v6/v7 while this app uses v8.4; both add data/UI framework dependencies without providing backend authorization. The Admin framework review sources: https://marmelab.com/react-admin/Documentation.html and https://refine.dev/docs/.

Fastify TypeBox route schemas are the API contract source. `docs/openapi.json` is generated from registered `/api/v1` routes; root `npm run api:check` verifies deterministic output, unique operation IDs, tags and RFC 9457 error schemas. The generated contract records cookie session security, pagination, ETag and If-Match behavior. Raw API docs are disabled in production unless `API_DOCS_ENABLED=true`.

## Student Web shell and UI primitives — Accepted

Keep three stable destinations (Decide, Explore, History), compact bottom navigation below 960 CSS px, and a 152px rail above it. The breakpoint fits the 720px content column plus rail/gutters rather than detecting devices. Use a compact campus/account context bar, system typography, semantic light/dark tokens, 24px icons, 44–48px or larger interaction targets, visible keyboard focus, and reduced-motion support. Supply-hour information remains honest; the current pilot selection policy below permits choosing a next meal outside supply hours. References: [Apple tab bars](https://developer.apple.com/design/human-interface-guidelines/tab-bars), [Apple accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility), [Material navigation](https://m3.material.io/components/navigation-bar/guidelines), [adaptive layout](https://m3.material.io/foundations/layout/applying-layout/window-size-classes), [WCAG 2.2](https://www.w3.org/TR/WCAG22/).

Student and Admin UIs use the same neutral surfaces and status colors for each appearance. The six stored accents vary the primary, hover, and selected-container colors. Swatches use the same CSS roles as the controls, and the page canvas is declared in HTML so the early initializer and application CSS agree on the startup color. [Material 3 color roles](https://m3.material.io/styles/color/roles), [Apple HIG Color](https://developer.apple.com/design/human-interface-guidelines/color), [theme verification](../plans/archive/2026-12-08-ui-theme.md).

Adopt `lucide-react` 1.54.0 (ISC) as the single icon family. Active interaction primitives are Radix Select 2.3.8, Dialog 1.2.0 and Toast 1.2.24 (MIT), . These support React 19 and leave styling with existing semantic tokens. React Aria Components 1.22.0 (Apache-2.0) was rejected because a second primitive system and larger package surface add migration cost without solving another current need. Native inputs remain field controls; no styled UI framework is adopted.

Account entry uses one `/account` surface that starts HENAU OAuth and accepts only validated internal return paths. (This replaces the 2026-10-09 `/account/login`, `/account/signup`, `/account/forgot-password` and `/account/reset-password` routes removed on 2026-11-02.) Background success uses one non-blocking Toast layer; offline menus use a persistent retryable banner; form and hard-page errors remain inline. Daily Dish/Stall exclusions stay device-local, expire by School local date and can be undone individually. Favorites are Offering-scoped, optional, and may be kept locally or saved to the signed-in account.

## Offering favorites — Accepted

Favorite v1 saves a concrete Offering: a dish sold by a particular stall. It does not introduce DishFavorite, StallFavorite or a polymorphic target. The durable relation is unique per `(user_id, offering_id)` and composite school foreign keys enforce both user and catalog boundaries. Archived or disabled targets retain their favorites and remain removable, but cannot enter the active decision pool.

Anonymous favorites remain school-scoped IndexedDB records. Account favorites use the API; importing anonymous favorites is explicit and merges the Offering set idempotently. PUT and DELETE have natural resource idempotence; import deduplicates by Offering identity. A favorites decision scope narrows the catalog before existing availability, daily exclusions and recent-meal penalties apply. An empty pool never silently falls back to the full menu. Drawing, accepting and recording a meal remain distinct operations.

The representative preview fixture is synthetic development data. It exercises multiple locations, shared dishes, prices, schedules, exceptions and archived history; it makes no claim about actual HENAU dining data or production capacity. Production availability continues to use actual school-local time. Automated time-boundary tests use explicit instants.

## Decision reel — Accepted

The Web decides once through the existing shared decision engine, then animates only presentation. Intermediate reel items come from the currently eligible loaded candidate set and create no draw request, event, acceptance or meal record. The final reel item is the predetermined draw result. A short CSS/timer sequence is used without an animation dependency; reduced-motion settles immediately. Closing the sheet or changing route cancels the sequence.

## Appearance preferences — Accepted

Appearance (`system`, `light`, `dark`) and accent (`jade`, `ocean`, `iris`, `amber`, `rose`, `graphite`) are independent anonymous-capable local presentation preferences. A synchronous prepaint script sets document appearance, accent and browser chrome color; system mode follows `prefers-color-scheme`. Components continue to use one semantic token set, while status colors do not vary by accent. Six fixed curated palettes do not justify a runtime Material Color Utilities dependency; no Material components or wallpaper-derived colors are used.

Each accent is a complete light/dark semantic scheme: it changes background, surface/container, border, text, primary, primary-container and focus roles together. It does not define per-component colors. Danger, warning and success preserve meaning and do not vary by accent.

## Manual meal and Rating — Accepted

MealLog can be manual without DecisionAcceptance; its source remains `manual`, and server snapshots remain authoritative. Anonymous manual meals stay in school-scoped IndexedDB until the user explicitly imports device history after login. A manual Offering picker shows active catalog Offerings; a user may instead enter a label and optional price when a dish is missing or archived. Import sends manual rows through the existing idempotent MealLog command using the stable local meal ID; it does not upload unrelated local data. Existing accepted-meal import remains unchanged.

`occurredAt` is entered as wall time in the school IANA time zone returned by bootstrap; that server-owned setting defaults to `Asia/Shanghai`, with no student-side time-zone preference. Reject future times and nonexistent local times; if a wall time occurs twice during a clock fold, require the user to select its offset. No lower historical-age limit is added. Owners may correct timestamps, replace the Offering on manual meals, or delete their own MealLogs under the policy below. Offering Rating stays unique per user × Offering, independent from MealLog; create/update/revoke remain optional and require authentication. A rating error never rolls back a saved MealLog.

## Custom pools and Personal Insights — Removed 2026-11-01

Both were removed to keep the product focused on choosing and recording meals. Migration 0019 drops the pool tables; MealLogs are unchanged.

## Media associations — Accepted

An owner may enable an unlisted read-only link. The service generates 256 bits of random token material, stores only its SHA-256 digest, redacts token path segments from request logs, and uses the pool revision ETag for share rotation. Revocation clears the digest; rotation invalidates the previous link. Disabled owners or schools also make the link unavailable. The share endpoint deliberately does not persist the raw token in an idempotency receipt: if a response is lost, the client refreshes pool state and may rotate again. Shared DTOs expose no owner identity or internal IDs. A same-school recipient copy creates a new owned pool and clones personal candidates; cross-school copy returns not found. No public gallery, search, comments, or moderation is included.

Pool draws reuse the weighted selector used by the official decision engine. Currently unavailable official Offerings are excluded; custom candidates remain eligible. A pool draw is presentation/choice only and does not create a DecisionSession, DecisionAcceptance, Favorite, Rating, or MealLog.

## 2026-10-10 — Offering detail aggregates — Accepted

Offering detail shows the active Rating average/count/distribution and server MealLog count for the trailing 30 days. Public responses contain aggregates only, never user identifiers or rating comments. Meal counts come from saved MealLogs only; draws and DecisionAcceptances are not meals. Explicitly imported anonymous MealLogs may count after they become authoritative account records. Personal counts, last-meal time and the current user's Offering rating require authentication and are school/user scoped. History may open its preserved Offering snapshot if the current catalog entry is archived or unavailable.

## 2026-10-11 — Explicit Explore decision scope — Accepted

Decide defaults to all canteens in the current campus. Explore state cannot silently alter that scope; the user must select “从当前范围帮我选”. The handoff carries only the selected canteen and active-favorites flag, both already represented by the decision domain. Search text is excluded. Availability and daily exclusions remain hard eligibility rules, while recent meals remain a soft preference. Leaving the Decide route clears the handed-off scope.

## 2026-10-10 — Typed media relations — Accepted

DishMedia represents general Dish imagery, OfferingMedia represents a dish as sold by one Stall, and StallMedia represents storefront/window wayfinding. Keep these as typed association tables; no polymorphic owner/target type. Store metadata in PostgreSQL and image bytes outside it. Object-storage provider remains Open.

## 2026-10-10 — Development Media workflow — Implemented

Offering detail uses OfferingMedia first, then DishMedia; StallMedia remains a separate wayfinding gallery. Each typed association stores sort order, one cover marker and alt text. Removing an association does not delete a Media row or shared bytes. Admin upload is limited by existing `catalog.edit` school/campus/canteen/stall scope; Media metadata has composite school foreign keys. Anonymous/public reads serve only ready, linked media belonging to the deployment's active school, with a 60-second cache because link visibility can be withdrawn.

Native single-file input is sufficient for this first bounded Admin flow; Uppy is not added. `@fastify/multipart` 10.1.3 (MIT) is used for bounded Fastify 5 multipart parsing. Sharp 0.35.5 (Apache-2.0; Node >=20.9, prebuilt packages for supported Linux/macOS/Windows architectures) verifies image bytes and re-encodes JPEG/PNG/WebP to metadata-stripped WebP, storing a 1600-pixel main image plus a 480-pixel thumbnail. Input is limited to 8 MiB, 40 million decoded pixels and 10,000 pixels per dimension; output is limited to 1600×1600 and 4 MiB, thumbnail to 1 MiB. Development bytes use `.local/media`; production storage intentionally remains unconfigured and returns 503. No object-storage provider or garbage collector is implemented.

## 2026-10-10 — Development runtime and Auth reliability — Implemented

Development preview stays on loopback HTTP. Public HTTPS is the Cloudflare pilot (see the Cloudflare decision below); Better Auth trusts only exact configured origins with Origin/CSRF checks enabled. Production auth, secrets, and origins remain separate.

Manual QA credentials are not valid merely because `.local/dev-accounts.json` contains a password. Superseded 2026-11-02: the password seeder, `.local/dev-accounts.json`, and `--verify`/`--show` were removed with the email stack. The diagnostic fingerprint still hashes only host/database/school identity inputs and does not expose connection details.

The Vite Preview process remains the existing preview server. The small `dev:doctor` command checks DB migration/fixture state, preview/API/Web revisions and target, HENAU credential presence, auth origins, and Node/npm. The old `/api/v1/runtime` diagnostic gains a non-production-only target fingerprint so local seeding and the live API can prove they reach the same DB. No runtime service or deployment framework is added.

## 2026-10-10 — Preview process identity — Implemented

`npm run preview` builds the current checkout, applies incremental DB migrations, then starts API and Web together. It can terminate only a prior preview process recorded by this checkout and verified by PID, command, and working directory; unknown port owners are never killed. API and Web expose the same non-sensitive build revision for smoke verification. Raw HTTP remains anonymous-only. Production cookies remain Secure; development also uses Secure cookies when any exact HTTPS auth origin is configured, and Origin/CSRF checks remain enabled.

## Development access and catalog CSV — Implemented

The canonical preview binds loopback. Raw HTTP network IPs remain untrusted. `TRUSTED_PROXY_IPS` accepts exact IP addresses or CIDR ranges and defaults to no trusted proxies. Vite appends the connecting peer for API proxy requests.

Contribution submission and media upload use route-scoped in-memory limits (10 and 5 per hour per client IP); no global GET throttle or external store is added. `@fastify/rate-limit` 11.2.1 is MIT and its compatibility table supports Fastify 5.

The catalog CSV workflow uses the maintained `csv-parse` and `csv-stringify` packages (MIT) for one current human-oriented contract, with bounded file/row/record limits. Preview is read-only, commit revalidates digest and catalog revision in a transaction, and audit is atomic. It is a focused operator workflow, not a general data synchronization API.

Official reference review: [React-admin List/Datagrid](https://marmelab.com/react-admin/List.html), [Refine List](https://refine.dev/docs/ui-integrations/ant-design/components/basic-views/list/), and [Appsmith Table](https://docs.appsmith.com/reference/widgets/table). The useful common patterns are visible work context, server-owned pagination and filters, separated row actions, explicit selected/bulk actions, and preview before commit. No code or assets were copied and no framework was installed. Current custom Admin remains better fitted to existing RBAC, school scope, revisions, audit, media, and domain APIs.

## Admin operations and Data Quality — Implemented

Admin stays a focused custom application built from existing React, Radix, Lucide, and semantic CSS tokens. Desktop gets a persistent operations rail, context bar, wide native tables, cursor-backed filters and inline domain actions; narrow screens retain an emergency-edit layout. TanStack Table is not added: catalog's current server-owned ordering/filtering and these simple operation tables do not need client sorting, column state, selection, or a table engine. TanStack Table 9.2.8 is MIT and supports React 19/server state, but its headless behavior would not create the workspace design and adds package/bundle surface without a current behavior gap. Re-evaluate only if shared server-table behavior grows.

The Data Quality endpoint uses current school-scoped PostgreSQL facts and `catalog.read`; findings are not a score. It flags enabled Offerings with no currently valid price, enabled Offerings whose Dish or Stall hierarchy contains a disabled/archived parent, enabled Offerings without OfferingMedia or DishMedia, active Stalls without StallMedia, and active Dishes with no enabled Offering under active parents. It does not flag missing schedules because the current model has no universal schedule-required rule. Each item links to the existing filtered catalog edit list.

`admin_audit_events` is append-only in normal application behavior and records actor, school, action, resource, hierarchy scope, request ID, time, and bounded safe summary metadata. Audit reads require `catalog.audit.read`, granted with the existing catalog-manager role; the event query also filters to each principal's campus/canteen/stall scope. Catalog, price, schedule, exception, and media-association mutations insert audit rows inside their existing PostgreSQL transactions. Failed mutations roll back both records; retries protected by If-Match do not create a second event, media PATCH no-ops do not increment the catalog revision or append an event, and repeated detach does not append another event. The trusted grant CLI remains outside the audit UI/API because there is no self-service grant mutation endpoint.

The importer uses `csv-parse` 7.0.3 and export uses `csv-stringify` 6.9.0 (MIT, ESM-compatible); shared-pool route limits use `@fastify/rate-limit` 11.2.1 (MIT) with Fastify 5.12.5. These are the current npm releases checked on 2026-10-10; install, typecheck, integration and E2E gates passed. CSV syntax uses the maintained parser/stringifier; the application owns scope and domain validation. The bounded synchronous parser is appropriate for the 2 MiB / 500-row cap; stream parsing is available if the documented bounds materially increase. Sources checked: [csv-parse](https://csv.js.org/parse/), [stream API](https://csv.js.org/parse/api/stream/), [encoding](https://csv.js.org/parse/options/encoding/), [csv-stringify](https://csv.js.org/stringify/), [Papa Parse](https://www.papaparse.com/docs), [rate-limit plugin](https://github.com/fastify/fastify-rate-limit), [npm package](https://www.npmjs.com/package/@fastify/rate-limit).

## 2026-10-10 — Development Admin alias — Superseded 2026-11-02

The optional Admin alias bound one assigned RFC1918 IPv4 address on port 19357 and was restricted to the synthetic `eat_stage03_dev` database. It used the same Web/API build, redirected `/` to `/admin`, disabled HENAU, and allowed non-Secure cookies only in this guarded development mode. It was removed with the email stack: it depended on password sign-in and could not complete a school OAuth callback.

## 2026-10-10 — Owner MealLog correction and deletion — Accepted

An authenticated owner may correct their MealLog time with optimistic `If-Match`; only `manual` records may also be assigned a different active same-school Offering. The API never accepts owner or school IDs. Acceptance-linked Offering/provenance, source, original record time, and ownership stay fixed. When time or Offering changes, rebuild the Offering snapshot as needed and resolve price from `price_history` at the corrected instant; absent a matching price means unknown, never reuse the old amount. A user may delete their own MealLog with `If-Match`; deletion removes the linked personal `meal_logged` snapshot and creation receipt atomically, while Acceptance, Favorite, and Rating remain independent. Public meal aggregates reflect the remaining MealLog rows. Revision guards concurrent devices; a generic arbitrary MealLog PATCH remains out of scope.

The synthetic preview catalog stays deterministic and insert-only. Its additional 136-Offering catalog, varied schedules/prices and evening sample are only for UI evaluation; no fixture fallback or synthetic data enters production. School-local weekly schedule intervals remain half-open.

## 2026-10-10 — Fixed and variable Offering prices — Accepted

The automatic cancellation described in this historical entry was superseded on December 8, 2026. Direct and CSV edits now preserve future plans and reject switching to variable while a plan exists.

Every Offering is explicitly `fixed` or `variable`. Migration assigns `fixed` to all existing rows, including rows with no current price, so data gaps remain visible until an Admin explicitly selects variable. Variable means “price to be confirmed on site”; no active or future fixed-price interval remains, while historical intervals remain retained. Switching from fixed closes the active interval and cancels future planned intervals. Data Quality reports missing current price only for fixed Offerings.

## 2026-10-11 — Admin overlay and catalog identity — Implemented

Admin uses the installed MIT Radix Select, Popover, and DropdownMenu primitives for consistent keyboard, outside-dismissal, Escape, collision, and focus behavior. `@radix-ui/react-popover` 1.2.0 and `@radix-ui/react-dropdown-menu` 2.1.25 support the current React 19 stack. The official React Bits source is not copied or installed because its Commons Clause is not plain MIT; its interaction is reference-only. A searchable combobox is not added because the current catalog fits the existing Select + pagination pattern.

Offering Dish and Stall parents cannot change after creation under the existing API validation. Admin shows readable Dish key/name and Stall location context, and edits only the supported pricing mode with the existing revision ETag. CSV scaffold rows with both Dish fields blank are ignored; partial rows remain validation errors, and preview shows campus/canteen/floor/Stall context.

## 2026-10-11 — Human catalog workflow and canonical CSV — Accepted

Normal catalog entry starts from an existing Stall and creates Dish + Offering + optional fixed price transactionally. Precise supply schedules and date exceptions remain available in advanced Offering controls. Import, template, and export share one schema: `schemaVersion,campusName,canteenName,floorName,stallName,stallId,dishKey,dishName,pricingMode,price,currency,enabled`, with `schemaVersion=1`; older compact headers are rejected. Chain/bakery Stalls may exist without invented SKU Offerings. Admin’s header quick control edits the same local mode, accent, and text-size preferences used by the rest of Web.

## 2026-10-10 — Local text-size preference — Accepted

The existing appearance preference stores one bounded anonymous-capable text choice (`standard`, `larger`, `largest`) and applies it to semantic typography tokens. Browser zoom remains independent. Admin uses a denser semantic base while honoring the same text preference; theme and accent stay shared.

## 2026-10-11 — Decision-first campus scope — Accepted

The product's primary job is helping a user decide what to eat next. Default decision scope is the user's current campus and all canteens there. Favorite and canteen refinements remain available on demand. Student content filters use compact chips instead of checkbox-shaped controls. Rating, Review, community, and contribution entry points must stay secondary to opening the app, choosing a meal, and seeing the result.

## 2026-10-11 — Governed catalog submissions — Accepted

The authenticated v1 submission kinds are `stall_wayfinding`, `offering_correction`, and `product_feedback`, with explicit `stall_id` / `offering_id` references rather than polymorphic target IDs. Owners can see and withdraw their own pending submissions only. Submitted corrections are suggestions, never direct writes to official catalog rows. Admin applies any actual Offering correction through existing catalog validation, revision, price-history, RBAC, and audit services before marking the report accepted. Wayfinding media stays private while pending and becomes public only after a scoped Admin acceptance transaction links it to `StallMedia`, updates catalog revision, appends audit, and resolves the submission together. No reputation score or public submission feed is introduced.

`accepted` means Admin accepted the report, not that every suggested catalog edit was applied. Admin saves Offering corrections through catalog services before accepting, but those operations are not transactionally coupled. Student copy says “已受理”; approved Stall photos separately say “照片已公开” after promotion. Keep Rating compact: average/count appear on detail, not the decision list, and comments stay private to the author. Public Text Review is **Deferred** until evidence shows Ratings fail to answer a concrete decision need; moderation, reporting, author controls, privacy, and decision-friction costs currently exceed demonstrated value.

## 2026-10-11 — Minimal campus announcements — Accepted

Announcements may target one school-wide or campus scope, have an explicit enabled time window, and include an optional approved internal route only. The student app displays no empty announcement surface and at most one active announcement for the current campus. This is not a CMS or notification system.

## 2026-10-11 — Operational CLI write boundary — Accepted

`npm run ops` provides bounded, school-filtered JSON inspection inside a PostgreSQL read-only transaction. It has no arbitrary SQL or generic mutation interface, and it avoids personal MealLog history. All normal writes remain in Admin Web/API domain operations. Any future repeated maintenance write needs a specific use case, dry-run/apply behavior, domain validation, and audit.

## 2026-10-11 — Pilot feedback and announcement closure — Accepted

Submission `accepted` means an administrator accepted the report. It does not prove an Offering correction or text-only wayfinding change was applied, so student status uses “已受理”; only promoted Stall photos say “照片已公开.” Do not add an applied marker until successful catalog mutation can be proven. Admin opens the exact target in a new tab to preserve the review context, edits through existing catalog services, then records acceptance in the original tab. The operations remain separate and are not described as atomic.

Dismissible Announcements store dismissal locally under their ID and revision. A revision change may show the notice again. Important announcements can be marked non-dismissible. This adds no account sync, notification center, or read receipt. Public Text Review remains Deferred: no concrete decision value has been demonstrated to justify its moderation, privacy, abuse, and UI costs; existing Rating and private notes remain unchanged.

## 2026-10-11 — Internal contract and request boundaries — Implemented

Web JSON requests share one small client for common headers, RFC 9457 error details, ETag, and catalog-cache metadata. Domain modules retain explicit operations; no generic REST SDK was introduced. School-wide Admin permission checks reuse the existing Admin authorization module. Offering price labels use one Web semantic formatter so variable, fixed, and missing-price states remain consistent.

## 2026-10-28 — Local meal ownership and import boundaries — Implemented

Device-local MealLogs carry an optional `ownerUserId`. First paint and failed cloud reads show only records owned by the current account plus unowned guest records; another account's local records never appear. A successful cloud read replaces that list with cloud rows plus current-account pending rows. Unowned manual `pending` records written by older builds stay on the device but are neither displayed nor imported, because no account attribution can be proven and guessing would cross accounts. Account import sends only current-account manual records and unowned guest records.

The import endpoint enforces its own boundary instead of trusting client snapshots: labels must be non-empty and at most 200 characters, image URLs at most 2048 characters and either `https://` or a same-origin `/` path; violations return 422 `invalid_import`. Web import reuses the shared JSON transport, and signed-in favorites/history load concurrently so first paint no longer waits for personal reads.

Follow-up hardening keeps UI state truthful: an auth-check failure shows a retry banner and blocks account-scoped favorite writes instead of silently acting as a guest; a stale local acceptance expires on the next school-local day; all pending-history rebuilds share one owner/pending selector; detail summaries refresh after saves; malformed cursors and blank or reversed inputs return 400/422; PostgreSQL constraint text is no longer echoed to clients.

## 2026-10-29 — Near-white light theme and layout-led copy — Accepted

Light mode uses near-white page and card surfaces (`#fafafa` / `#fff`) for every accent so the day theme reads as paper rather than a tinted panel; accents stay identifiable through primary and focus colors. Dark mode keeps its per-accent surfaces. Student and Admin copy remove labels that repeat what layout already communicates: no eyebrow above the decision result, no second Explore invitation next to the Explore navigation, and no repeated explanations on account surfaces. Add copy only when the control, state, or consequence cannot be inferred from placement.

## 2026-10-29 — Docker deploy artifacts — Implemented

The deployable unit is two images from one multi-stage `Dockerfile`: `api` runs migrations from `packages/db/dist/migrate.js` before `apps/api/dist/server.js`, and `web` is nginx serving the built SPA and proxying `/api` to the API. `compose.deploy.yaml` owns PostgreSQL and the app network; the host database stays in the development `compose.yaml`. Production keeps the existing HTTPS and origin checks, so `PUBLIC_URL` must be the exact public HTTPS origin. Media storage remains disabled in production until an object-storage adapter exists; the unused `media-data` volume is reserved for that adapter rather than silently writing local files.

The web image caches hashed assets immutably, never caches `index.html` or `sw.js`, and keeps SPA fallback for client routes. The web container is pinned to `172.31.0.10` and the API trusts only that exact proxy address. Trusting the whole Compose subnet would also trust the Docker gateway, allowing a client-supplied `X-Forwarded-For` to bypass rate limits. nginx resolves `api` through Docker DNS with a 10-second validity window, so recreating the API does not leave a stale upstream. nginx replaces `X-Forwarded-For` with Cloudflare's `CF-Connecting-IP` when present, so rate limits stay per client behind the tunnel; without that header it falls back to the proxy peer.

WebKit E2E now runs on Ubuntu without root: `scripts/install-webkit-libs.sh` downloads the missing runtime packages and links them into the Playwright browser bundle. The smoke test had never actually run before because launch failed; it now follows the real UI (expand 调整范围, press the 只从收藏中选择 toggle) instead of assuming a hidden checkbox.

## 2026-10-29 — Public Docker cutover — Implemented

The public pilot now runs from the Docker Compose stack rather than host `tsx`/Vite preview processes. The Cloudflare Tunnel ingress targets the loopback Web listener, so `https://eat.ychub.xyz` stays the only public origin and internal ports never appear in links. The pre-cutover database was dumped and restored into the Compose PostgreSQL volume before the tunnel was switched; the temporary verification account used for the smoke test was removed. At that time email signup, Mailpit verification, login, `/account`, the `/admin` Access challenge, mobile layout, and axe WCAG A/AA were verified on the public hostname. Superseded 2026-11-02: email, Mailpit, and SMTP were removed; sign-in is HENAU-only. `cloudflared` now runs as a Compose `tunnel` profile service; all services use `restart: unless-stopped`.

## 2026-10-29 — Campus profile as Admin-managed facts — Implemented

Student-facing campus facts live on the campus row: `address`, `overview`, `colleges`, `majors`, and `guidance`. Colleges and majors are ordered string arrays so the Admin form can edit one item per line without a second join table; guidance holds only campus-specific rules, and a rule that applies to one campus is stored once there rather than copied to every campus. The public bootstrap exposes these fields with the existing campus list, and the Explore screen shows them in a collapsed `校区速查` panel for the selected campus. Empty arrays render nothing. Marketing prose and repeated school-wide descriptions are not stored.

## 2026-10-29 — External design libraries evaluated, not adopted — Accepted

The supplied card grid lists GitHub projects and star counts, not installable Agent Skills. Checks with `npx skills add <repo> --list` on 2026-10-29 found no `SKILL.md` in `radix-ui/colors`, `fontsource/fontsource`, `mermaid-js/mermaid`, `rough-stuff/rough`, or `simple-icons/simple-icons`; each returned “No valid skills found.” `shadcn-ui/ui@shadcn` exists, but the skill is tied to the shadcn CLI and Tailwind registry, while this app keeps custom semantic CSS, Radix primitives, and Lucide icons. Adopting it would replace the design system rather than refine it.

Radix Colors is not added because the six existing palettes already pass axe contrast checks and changing token sources would risk regressions for no user-visible gain. Fontsource is not added because system fonts render Chinese better and avoid another font request; Rough.js conflicts with the M3 Expressive geometry and motion already in use; Simple Icons is for brand marks the product does not display. README Stats and Markdown Badges serve no application need. GitHub renders the Mermaid architecture overview directly, with no runtime dependency. Install a library only when it replaces a concrete current gap, not because it appears in a design list.

## 2026-11-01 — API error, transaction, and permission foundations — Accepted

Routes throw `failure(status, code, detail)`; one Fastify error handler (`apps/api/src/problems.ts`) writes every RFC 9457 response. `code` is the stable client contract; `title` comes from the status and `detail` is concise Simplified Chinese because the Web shows it. Raw SQL unique/foreign-key violations become 409 `conflict`, other unexpected errors become 500 `internal_error`; explicit 5xx failures keep their domain code. Transactions use `withTx` in `commands.ts`. Grant checks use one SQL builder, `grantExists`, in `auth/permissions.ts`; `allowed()` share-locks the matching grant row so a concurrent revoke waits for an in-flight edit. The generated OpenAPI references one `Problem` component and lists only the error statuses each kind of route can return.

## 2026-11-01 — Admin as an operations workspace — Accepted

Admin is a separate routed app (`apps/web/src/admin/`) mounted outside the student shell, with its own access gate from `GET /api/v1/me`. It is built for operations, not as a copy of the student UI: dense native tables with server sort, row selection, a bulk bar backed by one all-or-nothing `PATCH /api/v1/admin/catalog/:resource`, keyboard control (`/`, `j`/`k`, `x`, `Enter`), editors in side drawers, and cursor pagination through one `usePagedList` hook. TanStack Table was re-reviewed and is still not added: sorting, filtering, and paging stay server-side, so its row models would go unused. Revisit if column pinning or resizing, virtualization, or client-side grouping is needed. Admin uses the stored appearance preferences and has no appearance control of its own.

## 2026-11-02 — HENAU-only school identity; email stack removed — Implemented — Superseded December 13, 2026

The Admin login and provisioning described below were superseded by independent password Admin on December 8, 2026. Public HENAU sign-in is paused.

Owner decision: the product signs in only through HenAU's own OAuth service. Better Auth keeps its generic OAuth provider `henau`, but `emailAndPassword`, email verification, password reset, SMTP delivery, Mailpit, the email-based QA account seeder, and the LAN Admin alias are removed. `authConfig` is enabled only when `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `SCHOOL_ID`, `HENAU_CLIENT_ID`, and `HENAU_CLIENT_SECRET` are valid; otherwise the API starts with auth disabled and `/api/v1/auth/providers` returns `{ "henau": false }`. `/api/v1/me` reports the HENAU identity source and does not expose the synthetic `@identity.invalid` address. A principal must have a linked `henau` account, so credential-only rows left from the previous schema grant nothing.

The reference clone `refs/repos/henau-microservice` (dev `a8ff750`, no project-level license) uses the older `appid`/`secret` GET `access_token` and `userinfo` calls. It confirms the authorize URL, `henauapi_login` scope, and `henau_openid`/`user_name`/`user_number`/`user_section` fields, but the integration stays on the documented Native Style `client_id`/`client_secret` POST `open_access_token`/`open_userinfo` contract already recorded above. No source was copied.

Admin bootstrap is now `npm run admin:grant -- --list` followed by `npm run admin:grant -- <user-id> [scope] [resource-id]`; it refuses users without a linked HENAU account. E2E builds the workspace first and supplies non-production HENAU credentials so provider-route behavior matches the current source. The `email` column, `email_verified`, and the Better Auth `verification` table remain because Better Auth OAuth requires a unique email and stores OAuth state there; no schema removal is part of this change.

## 2026-11-21 — All-day pilot meal choices — Superseded December 8, 2026

Owner request: temporarily remove the time gate on choosing a meal. The shared decision filter and API acceptance permit enabled catalog Offerings outside supply schedules, during date exceptions, or without known hours. Catalog availability calculations and Admin schedules stay intact as information; they no longer determine selection eligibility. Disabled/archived catalog hierarchy, school/campus scope, favorites, daily exclusions, and recent-meal weights retain their existing behavior. No flag, schema change, or synthetic all-day schedules are introduced.

## 2026-12-08 — Anonymous catalog pilot — Superseded in part December 13, 2026

Public sign-in is paused. The catalog loads independently from existing sessions. New draws require confirmed supply at draw time. Accepting an already-drawn result records a choice and does not reserve a meal. Admin uses a separate password session, exact origin checks and current database grants. Optional legacy HENAU renewal remains independent of password Admin. See [authentication](authentication.md).

Catalog edits and CSV preserve future price plans on conflicts. CSV commit retains the authorizing grant row locks until publication completes. Public catalog responses bind revision and content to one transaction snapshot. The candidate uses an nginx loopback listener inside the Web container's network namespace for the Tunnel connector. The host-published listener uses the direct peer. This keeps per-client login throttling and requires an approved production ingress transition during restoration.

## 2026-12-09 — Student MVP and shared appearance — Superseded in part December 13, 2026

Students use Decide, Explore, History and Settings without a session lookup. Student JSON requests for public bootstrap, catalog and announcements use `credentials: 'omit'`. The student Web stores decisions, meal snapshots, daily exclusions and campus preferences on the device. Clearing history is school-scoped and atomic, and preference reset affects campus and daily exclusions. Old account-owned local records remain separate. Retired student routes cover account, favorites, sharing, ratings, feedback and cloud history. Existing API and storage contracts retain their data and access boundaries. Admin remains an independent password workspace and can link announcements to current public routes.

Shared appearance retains the stored accent and text-size identifiers. Light and dark surfaces use common neutral colors, with six accent families for actions, focus and selection. The startup script applies appearance before the app bundle and updates browser theme metadata. Portal controls, dialogs, Toast and Admin inherit the root appearance. The student navigation marks selection around the icon, with the whole item available to tap. Settings uses the persistent navigation to return to Decide.

## 2026-12-09 — Draw eligibility for unknown supply hours

Enabled catalog offerings with unknown supply hours can enter the same decision pool as offerings currently serving. Supply windows and closure exceptions still determine when an offering is unavailable. The public catalog filter `available=true` continues to require confirmed availability at the evaluation time. The Web rechecks the offering, current scope, daily exclusions, and supply hours on first confirmation using the catalog already loaded on the device. The cached catalog supports the same action offline. The API checks current eligibility when accepting a choice. Recording an already confirmed choice and adding a past meal stay independent of the current supply window.

## 2026-12-09 — Photo menu prices and unit pricing

An optional Offering `pricingNote` carries a variable unit price such as `¥1.48/50克` through Admin CSV, public catalog and local snapshots. Fixed prices keep using `PriceHistory`. For the Longzihu batch, `valid_from` records when the quoted price takes effect in the published catalog. The observation CSV preserves its collection date and source photo. A student announcement identifies the November 24, 2026 photo menu prices. See the [batch report](data/henau-longzihu-canteen1-floor3-batch-report.md).

## 2026-12-13 — Student account surface removed; Admin password auth retained — Implemented

The student app is anonymous end to end, so the HENAU OAuth provider, student Better Auth service, `/api/v1/auth/providers`, profile, favorites, ratings, cloud decisions and cloud meal APIs were removed. Student history, preferences and daily exclusions remain device-local in IndexedDB. Offering detail keeps its catalog record and media but no longer computes rating aggregates or 30-day meal counts. The unused IndexedDB `favorites` object store is removed by the v4 schema upgrade described below; no current code reads or writes it.

Contributions now means Admin announcements only. Student submission endpoints and Admin submission moderation were removed while the announcement routes, scoped RBAC, audit and public announcement reads remain. Historical `submissions`, `favorites`, `ratings`, `meal_logs`, `auth_*` and grant rows stay in PostgreSQL because production data exists; no migration was rewritten and no table was dropped.

## 2026-12-13 — Device-local schema v4 and bounded PWA caches — Implemented

IndexedDB schema v4 removes the unused anonymous-client `favorites` store during the normal upgrade while keeping `preferences`, `catalog`, `bootstrap`, `acceptances` and `meals` intact. Devices already at v3 do not lose meals, preferences or valid decisions, and a blocked or failed upgrade is surfaced without falling back to a lower version. Decisions marked `superseded` or `cancelled` more than 30 days ago are pruned at upgrade and on later acceptances; active and fulfilled decisions and all meal rows are retained. The client uses one shared IndexedDB connection, closes it when another tab needs a schema upgrade, fails blocked upgrades after a short grace period, and only requests `navigator.storage.persist()` after the first successful acceptance or meal write without promising permanence.

The service worker no longer caches public media: the previous `eat-public-images-v1` CacheFirst rule targeted a nonexistent `/images/public/` path, so it is deleted on activation and `/api/v1/media/:id` is network-only. Media can be revoked by the Admin, and the API's short public HTTP max-age remains the only media cache. Only complete public catalog JSON is cached (`eat-public-catalog-v1`, NetworkFirst with a 7-day, 36-entry bound); Admin, auth, private and media responses stay outside Cache Storage, and navigation fallback keeps excluding `/api`, `/admin` and `/auth`. Workbox-sourced catalog responses are labeled as cache and never overwrite the IDB snapshot, which is written only from one complete live catalog revision.

Admin keeps its independent password service, `admin-credential-command`, `auth_*` tables, permissions, Cloudflare Access entry policy, catalog/media/import/availability/audit/announcement tooling and runtime checks. `ADMIN_AUTH_SECRET` and the exact `BETTER_AUTH_URL` origin remain required; the student session secret, trusted-origin list and HENAU credential settings were removed from examples, Compose, E2E and dev-doctor.

## 2026-12-13 — Cloudflare Access Admin SSO — Accepted

Cloudflare Access already gates `/admin` at the edge. The API now also verifies the Access assertion for Admin API traffic instead of treating edge identity headers as presentation only. `jose` 6 (MIT, maintained by the JOSE specification author) performs JWKS signature verification, issuer/audience checks, and expiry/not-before validation. No cryptography is hand-rolled. The team domain supplies the issuer and default JWKS URL; the Access application supplies the audience. Enabled but incomplete or invalid configuration fails closed and logs a reason.

`admin_access_identities` maps a normalized verified email to one existing application user and school. A mapping alone grants nothing: the same users/schools/live-grant resolution as password Admin runs on every request, and the resolved user id remains the audit actor. The mapping command accepts only a credential-backed admin with a current grant. Edge email headers never establish identity, and an invalid Access JWT cannot fall back to a password session.

`ADMIN_PASSWORD_AUTH_ENABLED` defaults to `true` so the existing `/api/admin-auth/*` service remains available while real Access login is validated. Access wins when a verified JWT is present; only a missing header may use the password fallback. Once the Access flow is verified against the real audience and edge path coverage, the flag can disable the password routes. Public student endpoints and static `/admin` remain outside application-layer protection. Real production Access values and edge configuration are operator responsibilities and are not committed here.


## 2026-12-13 — Base UI drawer, grouped Settings and user-owned local data — Implemented

The draw result is a real bottom sheet rather than a dialog with a decorative handle. `@base-ui/react` Drawer (MIT, React 19) provides swipe-to-dismiss, backdrop, Escape and focus behaviour; the visible grabber is also a close button. Desktop keeps a centred dialog. The library is tree-shaken and added roughly 4 KB of transferred JavaScript; no Vaul, Ionic or MUI is introduced. A long dish name has its own wrapping title size, the two primary actions share one width, and the online supply note is no longer repeated.

Settings is a grouped list rather than a form. Appearance keeps the six semantic accent tokens and immediate persistence. History can be exported and imported as versioned JSON with strict size/schema validation, preview, stable-ID dedupe and no overwrite; import is local-only. Cache management refreshes the catalog and clears only app-owned public caches and catalog snapshots, never history/theme/preferences. About reads the actual build revision and links to the README, source, GitHub Star and the retained MIT attribution.
