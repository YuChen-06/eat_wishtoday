# Cloudflare Access admin SSO

## Goal

Verify Cloudflare Access JWTs at the API, map verified email addresses to existing
application admins, and keep the password admin session as an explicit fallback
while Access is validated. The edge continues to protect `/admin`; the API
requires a valid Access JWT for admin endpoints when Access is enabled.

## Implementation

- Add `jose` to `@eat/api`; verify `Cf-Access-Jwt-Assertion` with the team JWKS,
  issuer `https://<team-domain>`, audience, expiry/not-before tolerance, and a
  required email claim. Never accept edge email headers as identity.
- Add `admin_access_identities(email primary key, school_id, user_id, created_at)`
  with a composite FK to `(users.school_id, users.id)`, a schema definition, and a
  journaled migration.
- Add `scripts/grant-access-admin.mjs <email> <admin-username>`: resolve the
  existing credential-backed admin by its normalized identity email, require a
  live admin grant, then upsert the Access mapping.
- Resolve Access admins with the same users/schools/live-grant query as password
  admins. Add `/api/admin-access/session` and require Access (or the explicit
  password fallback) under `/api/v1/admin/*`.
- Gate `/api/admin-auth/*` behind `ADMIN_PASSWORD_AUTH_ENABLED !== "false"`.
  Access wins when present; an invalid Access JWT never falls back to password.
  Keep origin checks for writes.
- Expose auth mode through `/api/admin-access/session` response headers. Admin UI
  probes that endpoint, uses the Access session when enabled, and shows the
  password form only when fallback is enabled.
- Update OpenAPI security, environment examples, authentication and deployment
  docs, and the decision log.

## Tests

- Unit tests with generated RSA keys and `LocalJWKSet`: valid token, wrong
  audience/issuer, expired token, bad signature, malformed/missing header,
  forged email header with an invalid token, missing email, and misconfiguration.
- Integration tests: mapped Access principal and audited actor, no-grant denial,
  unmapped email denial, invalid JWT not falling back to a password session,
  password fallback still working, password routes disappearing when disabled,
  and fail-closed behavior for invalid Access configuration.
- Run `npm run check`, `npm run test`, `npm run build`, `git diff --check`, and
  regenerate/check OpenAPI.

## Outcome

- Implemented `jose` RS256/JWKS verification, fail-closed configuration, and
  normalized email-to-admin mapping with the same users/schools/live-grant
  resolution as password Admin.
- Added migration `0022_admin_access_identities` and
  `scripts/grant-access-admin.mjs`.
- `/api/admin-access/session` and `/api/v1/admin/*` use Access first; password
  fallback remains behind `ADMIN_PASSWORD_AUTH_ENABLED` and never accepts an
  invalid Access JWT.
- Admin UI probes the session capability headers, uses the Access session, and
  only shows the password form when the fallback is available.
- `npm run check`, full `npm run test`, `npm run build`, targeted admin e2e,
  OpenAPI regeneration, and `git diff --check` pass.

## Notes

- The repository's actual admin identity email is
  `admin-<sha256(normalized username)>@identity.invalid`
  (`adminIdentityEmail`), not a readable username. The mapping command matches
  the existing implementation so it resolves real credential accounts.
- Real Access login/AUD and edge path coverage require operator configuration;
  this branch does not invent production values. The command-line flags and
  environment variables to set are documented in `docs/authentication.md`.
