# Admin access operations

The Admin has two independent modes:

- **Cloudflare Access** for the public deployment. The API verifies the Access JWT and maps the verified email to an application admin with a live catalog grant.
- **Password login** for local development or self-hosted deployments that do not use Access. It remains available while `ADMIN_PASSWORD_AUTH_ENABLED` is `true`.

Both modes resolve the same application user, school scope and `catalog_manager` grant. The resolved user id is the audit actor.

## Cloudflare Access admins

Access-only admins do not need a password credential. After migrations, run the command with `DATABASE_URL` and `SCHOOL_ID` in the environment:

```sh
npm run admin:access -- list
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- grant operator@example.com OPERATOR_USERNAME
npm run admin:access -- revoke operator@example.com
npm run admin:access -- revoke operator@example.com --grants
```

- `grant ... --create` creates an Access-only user, a school-wide `catalog_manager` grant and the email mapping. Re-running it for the same email reuses that user.
- `grant ... OPERATOR_USERNAME` maps the email to an existing password Admin account with a live grant.
- `revoke` removes only the email mapping. `--grants` also revokes every live grant for that user.
- `list` shows mapped emails, display names, user ids and whether a live grant exists.

In Compose the same script is inside the API image:

```sh
docker compose --env-file .env.deploy -f compose.deploy.yaml exec -T api \
  node scripts/grant-access-admin.mjs grant operator@example.com Operator --create
```

Set `CF_ACCESS_ENABLED=true`, `CF_ACCESS_TEAM_DOMAIN` and `CF_ACCESS_AUD` before enabling Access. The Access application must cover `/admin`, `/api/admin-access/*` and `/api/v1/admin/*`. After a real Access login and one catalog read/write succeed, set `ADMIN_PASSWORD_AUTH_ENABLED=false` and restart the API. An invalid Access JWT is rejected and never falls back to a password session. Do not commit production AUD values or emails.

## Password admins

Set `ADMIN_AUTH_SECRET` to an independent secret of at least 32 characters and `BETTER_AUTH_URL` to the exact HTTPS origin with no path or trailing slash. The password command reads the password from stdin and never prints it:

```sh
credential-source | node /app/apps/api/dist/auth/admin-credential-command.js create OPERATOR_USERNAME
credential-source | node /app/apps/api/dist/auth/admin-credential-command.js rotate OPERATOR_USERNAME
node /app/apps/api/dist/auth/admin-credential-command.js revoke OPERATOR_USERNAME
```

`create` provisions the credential identity, application user and school-wide grant in one transaction. `rotate` changes the hash and invalidates sessions; `revoke` disables password login and invalidates sessions. The account and audit identity are retained. With Compose, run the same command through `docker compose exec -T api ...`.

## Secret rotation

If `ADMIN_AUTH_SECRET` is exposed, replace it in the secret store and restart every API process. If session tokens may also be exposed, `revoke` then `rotate` affected usernames so old sessions are deleted before access is restored. For a leaked Access email mapping, `revoke --grants` and create a new mapping only after confirming the operator identity.
