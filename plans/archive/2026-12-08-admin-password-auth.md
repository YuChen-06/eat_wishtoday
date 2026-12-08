# Independent Admin password authentication

- [x] Add a server-only Better Auth instance for Admin, reuse the existing credential and session tables, and route Admin APIs through existing RBAC with same-origin writes.
- [x] Provision and rotate credentials through a local operator command. Gate `/admin` on its own session and wire sign-in and sign-out.
- [x] Verify password lifecycle, existing records, endpoint authorization, browser flow, and review the scoped diff for handoff.
