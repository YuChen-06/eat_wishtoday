# Authentication

Students use the app anonymously. They can browse the menu, draw a meal, record device-local history, set dining preferences and change appearance without an account or session lookup. Student JSON requests for public bootstrap, catalog and announcements use `credentials: 'omit'`. Menu photos load through `<img>` and can carry cookies.

There is no student sign-in provider. The former HENAU OAuth integration, student session cookie and `/api/v1/auth/providers` route are removed. Historical `auth_*`, profile, favorite, rating and meal rows remain in PostgreSQL but are not exposed through a student API.

Admin uses its own password account and session namespace. Set `ADMIN_AUTH_SECRET` to an independently generated secret of at least 32 characters in the API secret store. Set `BETTER_AUTH_URL` to the exact public HTTPS origin with no path or trailing slash. The Admin session endpoint returns `204` for an authorized session, `401` without a valid session and `403` if its grant has been revoked. These responses use `no-store`.

Cloudflare Access protects the public `/admin` entry at the edge. Admin checks its own session on `/api/admin-auth/session` and on protected API calls. Cloudflare identity headers provide no application identity or authorization. Cloudflare's email PIN belongs to the edge policy.

Create, rotate, and revoke password accounts with the built command documented in [Admin credential operations](admin-credential-operations.md). Each credential account maps to an application user and a live catalog grant, so revoking the grant or disabling the user takes effect on the next request.

Sign-in is limited to eight requests per client IP per minute and 24 per normalized username per minute per API process. Nginx uses the TCP peer on the direct listener and the verified visitor address only on the private connector listener. Clients sharing a real public IP share its allowance. See [connector topology](deployment-cloudflare.md).
