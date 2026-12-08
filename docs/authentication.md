# Authentication during the public pilot

Visitors can browse the menu and use device-local history, dining preferences and appearance without signing in. The student Web app makes public catalog requests with credentials omitted. Admin uses its own password account and session namespace. The Admin session endpoint returns `204` for an authorized session, `401` without a valid session and `403` if its grant has been revoked. These responses use `no-store`.

Keep the existing `BETTER_AUTH_SECRET` and canonical `BETTER_AUTH_URL` when upgrading. Historical accounts, sessions and grants retain their database mappings. The API resolves a Better Auth cookie to an active application user and school with a linked HENAU account. Each admin operation checks the current grant for its permission and scope. The independent Admin service uses `ADMIN_AUTH_SECRET`, the `eat-admin` cookie, and `/api/admin-auth/*` routes. Its credential account maps to an application user and a live catalog grant, so revoking the grant or disabling the user takes effect on the next request.

Cloudflare Access protects the public `/admin` entry at the edge. Admin checks its own session on `/api/admin-auth/session` and on protected API calls. Cloudflare identity headers provide no application identity or authorization. Cloudflare's email PIN belongs to the edge policy.

Set `ADMIN_AUTH_SECRET` in the API secret store before enabling Admin. Create, rotate, and revoke password accounts with the built command documented in [Admin credential operations](admin-credential-operations.md). Cloudflare Access may remain as an edge entry policy, but its identity headers never authorize application actions. HENAU renewal remains an optional compatibility route for already-linked accounts and is independent of the Admin password session.

Sign-in is limited to eight requests per client IP per minute and 24 per normalized username per minute per API process. Nginx uses the TCP peer on the direct listener and the verified visitor address only on the private connector listener. Clients sharing a real public IP share its allowance. See [connector topology](deployment-cloudflare.md).
