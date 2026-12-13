# Docker deployment

The image pair is `api` (Fastify) and `web` (nginx serving the built SPA and
proxying `/api` to the API). PostgreSQL is part of `compose.deploy.yaml`.

## First run

```sh
cp .env.deploy.example .env.deploy
# edit .env.deploy: POSTGRES_PASSWORD, ADMIN_AUTH_SECRET, PUBLIC_URL, SCHOOL_ID
docker compose --env-file .env.deploy -f compose.deploy.yaml config --quiet
docker compose --env-file .env.deploy -f compose.deploy.yaml build
docker compose --env-file .env.deploy -f compose.deploy.yaml up -d --wait
```

Use `--env-file .env.deploy` for each deployment command. Exported shell
variables take precedence over that file. `config --quiet` checks interpolation
without printing resolved credentials.

The API entrypoint runs pending migrations before starting. A fresh database
needs the synthetic school/catalog fixture before `/api/v1/bootstrap` can
succeed:

```sh
docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T api \
  node packages/db/dist/seed.js
```

This fixture is for development/pilot data, not real campus data; skip it when
restoring an existing database. Host-local health checks and direct requests
use `127.0.0.1:18081` by default. The Compose Tunnel connector uses the separate
private listener in the Web network namespace. See [Tunnel ingress](deployment-cloudflare.md).
`WEB_PORT` changes only the direct host port. For example, set `WEB_PORT=8080`
if a direct proxy expects that port. Keep `WEB_BIND=127.0.0.1` unless the host
firewall is controlled. The connector ingress stays at `http://127.0.0.1:8081`
inside the Web network namespace.

Admin sign-in uses a dedicated password account. Create the first account after
the API has migrated the database, using the built command and a protected
stdin pipe. The command creates the application user and school-wide
`catalog_manager` grant in one transaction:

```sh
credential-source | \
  docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T api \
  node /app/apps/api/dist/auth/admin-credential-command.js create OPERATOR_USERNAME
```

Replace `credential-source` with the command that reads from your password
manager. The password is read from stdin and never belongs in the environment or shell
arguments. Use `rotate` to replace a password and invalidate sessions, and
`revoke` to disable the account. See [Admin credential operations](admin-credential-operations.md)
for secret rotation and recovery.

Cloudflare Access deployments can create an admin without a password credential.
The script is included in the API image:

```sh
docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T api \
  node scripts/grant-access-admin.mjs grant operator@example.com Operator --create
```

Set `CF_ACCESS_ENABLED`, `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD`, validate a
real Access login and catalog write, then set `ADMIN_PASSWORD_AUTH_ENABLED=false`.

## Operations

```sh
docker compose --env-file .env.deploy -f compose.deploy.yaml ps
docker compose --env-file .env.deploy -f compose.deploy.yaml logs -f api
docker compose --env-file .env.deploy -f compose.deploy.yaml up -d --build --wait
```

Data lives in named volumes `postgres-data` and `media-data`. Back up the
database with `pg_dump`; back up `media-data` separately.

## Release verification

`docker compose up --wait` checks process responsiveness. After a restore or
initialization, confirm that `SCHOOL_ID` names the intended active school,
`/api/v1/bootstrap` returns that school and the expected catalog revision, and
`/api/v1/offerings` and Explore match the approved catalog. Check the expected
revision in `/api/v1/runtime` and the Web page's `build-revision` meta tag.
For Tunnel deployments, also verify the private listener, live Tunnel, and
Access before approving traffic. Follow the [Tunnel verification steps](deployment-cloudflare.md#restart-and-upgrade).

## Rollback

Before upgrading, retain the running API and Web images under separate tags,
or keep the previous release checkout when the host cannot hold both image
sets. Record their `BUILD_REVISION`, deployment settings, and database backup. If the
prior images can use the migrated schema, restore both image tags to the names
listed by `docker compose --env-file .env.deploy -f compose.deploy.yaml config --images`,
set `BUILD_REVISION` to the retained revision, and run:

```sh
docker compose --env-file .env.deploy -f compose.deploy.yaml \
  up -d --no-build --pull never --wait api web
```

If both image sets do not fit, rebuild the retained revision's API and Web
images on a workstation, transfer them with
`docker save <image> | gzip -1 | ssh <host> 'gunzip | docker load'`, then use the
same `--no-build` command. Do not run the production build on a host whose free
space is below one image pair plus build headroom; the dependency install and
build output can fill the disk. Before switching, confirm that the retained
revision can read the current schema.

If the `tunnel` profile is in use and Web was replaced, recreate the connector
with `--profile tunnel up -d --force-recreate --no-deps tunnel` and recheck the
private ingress. If the rollback changes the ingress topology, use the
approved ingress for the retained release. If the old code needs the
pre-upgrade schema, restore the matching dump into a fresh database. The API
entrypoint only applies forward migrations. Repeat [release verification](#release-verification)
before switching traffic.

## Limits

- Production media storage is intentionally disabled in the API until an
  object-storage adapter exists; `MEDIA_LOCAL_DIR` is mounted for that future
  adapter, not active now.
- `TRUSTED_PROXY_IPS` defaults to `172.31.0.10`; the web container is pinned
  to that address. Do not trust the whole subnet: the Docker gateway would be
  trusted and client-supplied `X-Forwarded-For` values could bypass rate
  limits. If you change the subnet, update both the web `ipv4_address` and
  `TRUSTED_PROXY_IPS`.
- `POSTGRES_PASSWORD` must use URL-safe characters (letters, digits, `._~-`);
  it is embedded in the API's `DATABASE_URL`.
- `PUBLIC_URL` must be the exact HTTPS origin users open; Better Auth cookies
  are Secure and origin-checked.
- Public browsing starts without school or mail credentials. Preserve the
  existing `ADMIN_AUTH_SECRET` and `PUBLIC_URL` on upgrade. Admin operations
  require the independent Admin password session and a current application
  grant.
- nginx replaces caller-supplied forwarding headers. Direct requests use the
  socket peer. Requests through the private connector listener use a validated
  `CF-Connecting-IP` for per-client limits. The API trusts only the exact
  `WEB_PROXY_IP` address.

## Troubleshooting

- `invalid pool request: Pool overlaps with other one on this address space`:
  another Docker network already uses `172.31.0.0/24`. Change the `app-net`
  subnet in `compose.deploy.yaml`, the web `ipv4_address`, and
  `TRUSTED_PROXY_IPS` together.
- API exits with `BETTER_AUTH_URL must use HTTPS in production`: set
  `PUBLIC_URL=https://...`; plain HTTP is rejected by design.
- API exits with `DATABASE_URL is required`: the entrypoint refuses to migrate
  without an explicit database URL.
- `502` from nginx: wait for the API healthcheck to pass
  (`docker compose ps`); the web service starts only after it is healthy.
