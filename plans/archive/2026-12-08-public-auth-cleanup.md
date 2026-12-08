# Anonymous catalog and sign-in pause

Public browsing, appearance, device history and favorites work without school or mail credentials. Existing Better Auth sessions and HENAU account mappings still resolve to enabled application users. Keep an explicit HENAU renewal option for existing administrators because Cloudflare Access only gates the admin document at the edge and the application relies on scoped database grants for its API.

- [x] Trace public entry points, existing session resolution and edge and API authorization.
- [x] Decouple session configuration and catalog startup, remove public sign-in UI, and constrain optional admin renewal to linked users with active grants.
- [x] Validate local doctor, public browsing, historical sessions, blocked sign-in and admin API permissions against isolated PostgreSQL and browser runs.

## Verification and deployment handoff

- Isolated preview passes `npm run dev:doctor` with no school or email credentials. The catalog returns seeded Offerings and OAuth initiation, callback and email login routes return 404. Integration tests cover existing sessions with OAuth off, grant revocation, forged identity headers, and mocked HENAU renewal restricted to existing admins.
- `npm run check` passes. The isolated integration suite passed 61 tests on one run. The final `npm test` runs passed 142 of 143 tests, with the intermittent weighted-draw assertion in `apps/api/src/app.integration.test.ts` also reproduced on local `main`.
- Chromium E2E passes 103 specs, including the anonymous catalog, admin and offline storage checks. Local `main` reproduces the two remaining empty-menu failures in `tests/e2e/ui.spec.ts`. WebKit skipped because the host lacks shared libraries.
- Deployment follow-up in `compose.deploy.yaml` and `.env.deploy.example` defaults `HENAU_ADMIN_SIGN_IN` to `false` and makes the two HENAU credentials optional. `README.md`, `docs/deployment-docker.md` and `docs/deployment-cloudflare.md` need the current session and administrator grant requirements. The documented Cloudflare Access policy and the approved school callback still need production confirmation before enabling renewal.
