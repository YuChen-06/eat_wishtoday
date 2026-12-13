# Cloudflare pilot deployment

Public pilot: <https://eat.ychub.xyz> (Cloudflare proxied, standard HTTPS).
Admin UI: <https://eat.ychub.xyz/admin> behind Cloudflare Access. The Tunnel,
ingress, database and catalog are live; the public Web/API revision matches the
deployed `main` build. The December 8, 2026 outage, when the Tunnel had zero
connections, is historical. Admin operations are deferred for `0.1.0`; the edge
application covers `/admin` only and the API paths remain outside Access.

## Topology

- Cloudflare Tunnel `eat-wishtoday` runs as the `tunnel` Compose service
  (profile `tunnel`, `cloudflare/cloudflared:2026.10.5`).
- The production ingress points to `http://127.0.0.1:8081` inside the Web
  container's network namespace. The Compose `tunnel` service shares that
  namespace. This listener uses a valid `CF-Connecting-IP` from the connector.
  The host-published loopback port `18081` uses its TCP peer and ignores
  incoming visitor headers. `WEB_PORT` changes only this direct host port. The
  private ingress stays on `8081`.
- DNS: proxied CNAME `eat` -> `<tunnel-id>.cfargotunnel.com`.
- Access app: self-hosted `eat.ychub.xyz/admin`, one-time PIN identity provider,
  24-hour session, policy allows the authorized operator. The student app stays
  public. For API verification, the same application must also cover
  `/api/admin-access` and `/api/v1/admin`, otherwise the API receives no
  `Cf-Access-Jwt-Assertion` header and rejects Admin requests when Access is
  enabled. Do not expose the student JSON endpoints through Access.
- Admin API authentication: set `CF_ACCESS_ENABLED=true`,
  `CF_ACCESS_TEAM_DOMAIN`, and `CF_ACCESS_AUD` in the API environment, then map
  the operator email with `npm run admin:access -- grant <email> <display-name>
  --create` for an Access-only admin, or with an existing password Admin
  username instead of `--create`. Keep `ADMIN_PASSWORD_AUTH_ENABLED=true` until
  the Access flow is validated, then set it to `false` to remove
  `/api/admin-auth/*`.
- Origin: Docker Compose project `eat-wishtoday` from
  [`compose.deploy.yaml`](../compose.deploy.yaml): PostgreSQL, API on the private
  bridge, nginx Web on `127.0.0.1:18081`. The API trusts only the pinned web
  proxy (`172.31.0.10`); nginx resolves the API through Docker DNS.
- Store production settings in `.env.deploy` (ignored, mode 600) and pass it
  with `--env-file`. Set `PUBLIC_URL=https://eat.ychub.xyz` so Compose can
  derive `BETTER_AUTH_URL`. The deployment example and Compose default publish
  the direct Web listener at `127.0.0.1:18081`.

## Restart and upgrade

Use the approved GitHub checkout from the [release workflow](github-workflow.md).
Set `BUILD_REVISION` to the approved commit before building.

```bash
test "$(git rev-parse HEAD)" = "${BUILD_REVISION:?Set the approved commit SHA}" || exit 1
docker compose --env-file .env.deploy -f compose.deploy.yaml \
  --profile tunnel config --quiet
docker compose --env-file .env.deploy -f compose.deploy.yaml \
  --profile tunnel up -d --build --wait
# After replacing the Web container, recreate the connector in its namespace.
docker compose --env-file .env.deploy -f compose.deploy.yaml \
  --profile tunnel up -d --force-recreate --no-deps tunnel

# TUNNEL_TOKEN is stored in .env.deploy (ignored, mode 600).
```

Migrations run in the API entrypoint before the server starts. Check the local
origin and runtime revision on the deployment host:

```bash
direct=$(docker compose --env-file .env.deploy -f compose.deploy.yaml port web 80)
curl --noproxy '*' -fsS -o /dev/null -H 'Host: eat.ychub.xyz' "http://$direct/"
curl --noproxy '*' -fsS -H 'Host: eat.ychub.xyz' "http://$direct/api/v1/runtime"
```

After an upgrade or rollback that replaces Web, recreate the connector using
the `--force-recreate --no-deps tunnel` command. Check that the connector shares
the current Web container's network namespace and that its private ingress
answers with the expected runtime revision:

```bash
web=$(docker compose --env-file .env.deploy -f compose.deploy.yaml ps -q web)
connector=$(docker compose --env-file .env.deploy -f compose.deploy.yaml --profile tunnel ps -q tunnel)
test "$(docker inspect --format '{{.HostConfig.NetworkMode}}' "$connector")" = "container:$web"
docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T web \
  wget -qO- --header='Host: eat.ychub.xyz' \
  --header='CF-Connecting-IP: 192.0.2.1' http://127.0.0.1:8081/api/v1/runtime
```

Run the [database and catalog checks](deployment-docker.md#release-verification)
after a restore or initialization. Before approving public traffic, verify a
live Tunnel connection, then check the homepage, `/api/v1/runtime`, and
`/api/v1/bootstrap` over HTTPS through the real Tunnel. Verify that an anonymous
request to `/admin` reaches Access, that an authorized operator can reach the
Admin sign-in page, and that the independent Admin session and catalog grant
still control access to Admin API data.

### Service worker cache rule

The Cloudflare `http_request_cache_settings` rule matches host `eat.ychub.xyz`
and the exact path `/sw.js`. It sets `browser_ttl.mode` to `respect_origin`.
The operator purged the existing public `/sw.js` URL on December 9, 2026.
nginx sends `Cache-Control: no-store` on `/sw.js` on all response statuses.

After replacing Web, fetch `/sw.js` from the origin and twice through HTTPS to
check that each response returns 200 with `Cache-Control: no-store`, without a
Cloudflare cache hit or positive `Age`. Compare the public script with the
local origin script and open the student app in a browser with an existing
worker to confirm the registration can update.

```bash
curl --noproxy '*' -fsS -D - -o /dev/null -H 'Host: eat.ychub.xyz' "http://$direct/sw.js"
curl -fsS -D - -o /dev/null https://eat.ychub.xyz/sw.js
```

## Backup

```bash
docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T db \
  pg_dump -U eat -d eat --format=custom > eat-$(date +%F).dump
```

Restore into a fresh database with `pg_restore --no-owner --no-privileges`.
The pre-cutover dump from the old host database is kept in `.local/` during the
pilot.

## Verification log

### 2026-12-13 — Final navigation, settings and brand release

- Bottom navigation uses colour-only selection with a 160 ms transition and unchanged 44 px+ targets; desktop rail uses a row tint plus marker.
- Settings groups are 外观 / 用餐记录 / 存储 / 关于; persist denial is neutral and requested once; project links live in About.
- Manifest declares 192/512/maskable icons plus Apple Touch Icon; SVG favicon and all PNGs return 200 with correct MIME types. Source logo is shared with the README.
- Public catalog remains 168 enabled offerings. Cache headers and Admin/anonymous boundaries are unchanged from the previous verified deployment.

### 2026-12-13 — Native sheet, grouped Settings and PWA cache release

- Web and API run the same approved `main` revision; the public catalog still serves 168 enabled offerings.
- Result sheet uses the Base UI drawer with real swipe/grabber/backdrop/Escape dismissal; desktop is centred. Settings and About load on demand; the initial client entry is about 390 KB raw instead of 552 KB.
- IndexedDB v4 keeps meals/preferences/decisions, removes only the unused favorites store and bounds old superseded decisions. Public media is no longer written to Cache Storage; the legacy image cache is deleted on activation.
- Response headers verified: HTML `no-cache`/DYNAMIC, `/sw.js` `no-store`/BYPASS, hashed assets `immutable`/HIT, public API JSON DYNAMIC with Brotli, Admin/anonymous boundaries unchanged.
- Cloudflare Cache Rules, Analytics and R2 could not be inspected or changed with the available credentials; no Cloudflare configuration was altered.

### 2026-12-13 — Open-source readiness deployment

- Web and API run the same approved `main` revision; `/api/v1/runtime` and the
  `build-revision` meta tag agree.
- The public catalog serves 168 enabled offerings from the reviewed Longzihu
  batch; the disabled 大盘鸡 window stays absent. The database migration
  `0022_admin_access_identities` is applied.
- `/admin` redirects to Cloudflare Access. Anonymous and forged-header Admin
  API requests return `401`; `/api/v1/me` is `404`.
- The Access-only Admin CLI is present in the API image:
  `node scripts/grant-access-admin.mjs list` works against the production
  database. No Access email is mapped yet.
- Access JWT verification is implemented but `CF_ACCESS_ENABLED=false`. The
  current edge application still challenges only `/admin`; `/api/v1/admin/*`
  returns `401` instead of an Access redirect, so the application must be
  extended to the API paths before enabling Access and disabling password
  fallback.

### 2026-12-13 — Live MVP, catalog and restore check

- `docker inspect` shows Web, API and connector created from the `693b427`
  release; `/api/v1/runtime` and the `build-revision` meta tag both report
  `693b427ecfdb1d44d04dd60fc56c8e9796050889` on the origin and over HTTPS.
- Cloudflare delivered ingress configuration version 4,
  `eat.ychub.xyz -> http://127.0.0.1:8081`, and the connector registered
  connections. `/admin` returns 302 to the Access login; the student app and
  `/api/*` stay public.
- The live database holds one school, one campus, one canteen, one floor,
  16 operating units, 169 offerings (168 enabled), 166 fixed prices and
  catalog revision 23. The public catalog matches the reviewed CSV
  `henau-longzihu-canteen1-floor3-batch.csv` row for row: 168 enabled rows,
  identical prices, the two variable-price rows carry `¥1.48/50克`, and 5号
  校园大盘鸡 is absent because it is disabled.
- `pg_dump` of the live database restored into an isolated database with
  169 offerings, 166 prices and 16 stalls; the temporary database was dropped.
- Playwright against the public site at 320/390/430 px covered draw, accept,
  record, History persistence after reload, manual meal, theme persistence,
  Explore search, 404 and no page errors. `npm run check` and the full local
  Playwright suite passed (96 passed, 1 WebKit test skipped).

### 2026-12-09 — Live pilot service worker

- Chrome verified deployed revision `48d1adf` over two proxy paths. The
  service worker activated, controlled a subsequent tab, and precached all
  20 entries. Ordinary page requests returned 200. The observed 503 responses
  carried `cf-speculation-refused` and occurred on speculative prefetches.
- Cloudflare had overridden the origin's worker caching policy with a
  four-hour browser TTL. An isolated test of the same build installed and
  activated the worker with `max-age=14400` and with `no-cache`. The earlier
  installation stall remains unexplained. Public activation of the Live MVP
  candidate is a separate post-release check using an existing client profile.

### 2026-11-02 — HENAU-only build

Superseded December 13, 2026: HENAU sign-in and `/api/v1/auth/providers` were
removed from the application.

- Deployed runtime code `649e419c140b` with the `tunnel` profile (later docs
  and test-tooling commits do not change the image). `https://eat.ychub.xyz/`
  returns 200; `/api/v1/runtime` and the `build-revision` meta tag both report
  `649e419c140b`; `/api/v1/auth/providers` returns `{"henau":true}`.
  `--remove-orphans` removed the pre-G Mailpit container.
- `node scripts/preview-browser-smoke.mjs https://eat.ychub.xyz` passes at
  360, 430, and 1280 px: no page errors, no failed application requests, and
  no anonymous `/api/v1/me` request. The production browser run ignores the
  blocked Cloudflare Insights beacon and Cloudflare's 503 answers to
  speculative SPA prefetches (`cf-speculation-refused`); neither is an
  application failure.
- Sign-in start is wired: `POST /api/auth/sign-in/social` returns a school
  authorize URL whose `redirect_uri` is
  `https://eat.ychub.xyz/api/auth/callback/henau`.
- Blocker: the school test application rejects that
  callback with `{"status":"error","data":"redirect_uri 参数错误"}`. Its allowed
  redirect hosts covered only local development addresses. Public HENAU login
  stayed unavailable pending school approval of
  `https://eat.ychub.xyz/api/auth/callback/henau` to that application.

### 2026-10-30 — pre-HENAU pilot

- `https://eat.ychub.xyz/` -> 200 through Cloudflare; build revision
  `3f33f9e`; assets proxied and cached.
- `/api/v1/runtime` -> 200, `cache-control: no-store`; nginx replaces the
  forwarded chain with Cloudflare's `CF-Connecting-IP`, preserving per-client
  rate limits behind the tunnel.
- `/admin` -> 302 to the Access login page without an Access session.
- MCP `initialize` and `tools/list` succeed; the endpoint exposes `docs`, `search`, `execute`, and `whoami`.
- Public pages render at 390 px and 1280 px with no horizontal overflow and no
  axe WCAG A/AA violations; the only console error is a blocked Cloudflare
  Insights beacon in the local test network.
- Existing database data was dumped and restored before cutover; the temporary
  verification account was removed.
- The HENAU sign-in bullet in this entry could not be reproduced on the
  runtime deployed on 2026-11-02 (providers still reported
  `emailPassword:true`), so the 2026-11-02 entry supersedes it.

## MCP and API access

The account-scoped hosted MCP endpoint is `https://mcp.cloudflare.com/mcp`
(streamable HTTP). Initialize it with an `Authorization: Bearer <token>` header;
the token must be an account API token with the permissions needed for the
relevant zone, Tunnel, and Access resources. Keep the token in the operator's
local MCP/Claude configuration or an ignored environment file; never commit it
or paste it into a browser page. MCP is an operator convenience only: the
pilot's runtime health does not depend on it.

The `cloudflare` and `cloudflare-one` skills under the agent skill directory
describe product selection and Access configuration. This repository does not
vendor them. `cf`/`wrangler` are not required for the current host; Tunnel and
Access are managed through the dashboard, REST API, or MCP.

## Limits

- The tunnel is a Docker service with `restart: unless-stopped`; start it once
  with `--profile tunnel`. No host `cloudflared` process is required.
- Cloudflare Access currently names one owner email. Add members before sharing
  the Admin UI.
- Public sign-in is removed. Anonymous browsing requires no school or mail
  credentials. Keep `ADMIN_AUTH_SECRET`, `BETTER_AUTH_URL` and `PUBLIC_URL` on
  upgrade. Cloudflare Access gates the Admin entry at the edge; when
  `CF_ACCESS_ENABLED=true` the API independently verifies the Access JWT and maps
  its email to an application admin. Password Admin remains as the explicit
  `ADMIN_PASSWORD_AUTH_ENABLED` fallback until the real Access flow is validated.
- Object storage, off-host backups, and monitoring remain open.
