# Authentication

Students use the app anonymously. They can browse the menu, draw a meal, record device-local history, set dining preferences and change appearance without an account or session lookup. Student JSON requests for public bootstrap, catalog and announcements use `credentials: 'omit'`. Menu photos load through `<img>` and can carry cookies.

There is no student sign-in provider. The former HENAU OAuth integration, student session cookie and `/api/v1/auth/providers` route are removed. Historical `auth_*`, profile, favorite, rating and meal rows remain in PostgreSQL but are not exposed through a student API.

Production Admin operations are deferred for `0.1.0`. The implementation below remains in place, but no operator is mapped, the Access application is not extended to the Admin API paths, and password authentication stays enabled. Treat this as a deferred rollout, not a validated Access deployment.

## Admin access

Cloudflare Access protects the Admin entry at the edge. The same self-hosted application must cover `/admin`, `/api/admin-access/*` and `/api/v1/admin/*`; the student app and public `/api/*` stay outside Access. Edge email headers never establish application identity.

When `CF_ACCESS_ENABLED=true`, the API verifies the `Cf-Access-Jwt-Assertion` header with `jose`:

- signature against the team JWKS at `https://<team-domain>/cdn-cgi/access/certs`;
- issuer `https://<team-domain>`;
- audience `CF_ACCESS_AUD`;
- expiry and not-before with a small clock tolerance;
- a required email claim.

A verified email authorizes an application admin only through `admin_access_identities`: the address must map to an active application user in the configured school with a live admin grant. The mapped user id is the audit actor. Access mappings for both Access-only admins and existing password admins are managed with `npm run admin:access`, which reads `DATABASE_URL` and `SCHOOL_ID`:

```sh
npm run admin:access -- list
npm run admin:access -- grant operator@example.com Operator --create
npm run admin:access -- grant operator@example.com OPERATOR_USERNAME
npm run admin:access -- revoke operator@example.com --grants
```

`--create` provisions an Access-only admin, a school-wide catalog grant and the email mapping without a password credential. The username form maps the email to an existing password Admin with a live grant. `revoke` removes only the mapping; `--grants` also revokes every live grant for that user. See [Admin credential operations](admin-credential-operations.md).

Set `CF_ACCESS_TEAM_DOMAIN` without a scheme and `CF_ACCESS_AUD` from the Access application. `CF_ACCESS_JWKS_URL` is a test-only override. When Access is enabled but any required value is missing or invalid, Admin requests fail closed and the API logs the reason. Do not invent or commit production values.

`ADMIN_PASSWORD_AUTH_ENABLED` defaults to `true`, so the independent password service under `/api/admin-auth/*` remains available while real Access login is validated. Set it to `false` to remove those routes after the Access flow works end to end. Access takes precedence: a present but invalid Access JWT is rejected even when a valid password session cookie also exists. A missing Access JWT may use the password fallback while that flag is enabled; misconfigured Access never falls back.

Password Admin uses `ADMIN_AUTH_SECRET` (at least 32 independent characters), the exact `BETTER_AUTH_URL` origin, HttpOnly Secure cookies and the same live-grant check. Create, rotate and revoke password accounts with the built command documented in [Admin credential operations](admin-credential-operations.md). Admin writes keep the exact-Origin and `Sec-Fetch-Site` checks. `/api/admin-access/session` returns `204` for an authorized principal, `401` without a valid identity and `403` for a valid identity without a mapping or live grant; these responses use `no-store`.
