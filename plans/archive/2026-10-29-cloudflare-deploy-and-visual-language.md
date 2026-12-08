# Cloudflare Preview and Layout-Led Visual Language

## Goal

Ship the pilot at `eat.ychub.xyz` without rewriting the Node API: Cloudflare
Tunnel to the Docker Compose origin, proxied DNS, and Cloudflare Access on
`/admin`.
At the same time, make the light theme near-white, remove labels the layout
already explains, and keep the student and Admin surfaces mobile-first.

## Decisions

- Keep Fastify, PostgreSQL, and the built SPA on this host. A Workers rewrite
  would discard the existing integration tests and database boundary; Tunnel
  adds no application dependency.
- Tunnel origin is the production Docker Compose Web container on loopback;
  the public URL never exposes an internal port.
- Access is a self-hosted application scoped to `eat.ychub.xyz/admin` so the
  student app stays public while the Admin UI requires an allowed email.
- Light theme backgrounds are near-white (`#fafafa` page, `#fff` cards);
  accents remain distinguishable through primary color, not tinted pages.
- Copy follows "let the layout explain": no eyebrow above the decision result,
  no repeated Explore invitation while the bottom navigation already exposes it.

## Work

- [x] Remove the result eyebrow and duplicate Explore link.
- [x] Drop redundant signup and password-reset descriptions.
- [x] Near-white light palette for all six accents; dark unchanged.
- [x] Public axe pass at 390 px and 1280 px; e2e appearance pair assertions
      updated to encode the near-white scheme.
- [x] M3 Expressive reference collected in `refs/m3-expressive.md`; shape,
      spring motion, and emphasized type applied without new dependencies.
- [x] Reused the Cloudflare credential already stored for Claude Code MCP.
- [x] Created Tunnel `eat-wishtoday`, proxied CNAME, and Access app/policy for
      `eat.ychub.xyz/admin` (one-time PIN, owner email).
- [x] Verified HTTPS app, public login, `/admin` Access challenge, no-store API,
      proxied assets, and mobile rendering through the public hostname.
- [x] Cut over the tunnel from the old Vite preview to the Docker Compose
      origin; dump and restore the existing database first.
- [x] Verify public signup, Mailpit verification, login, `/account`, `/admin`
      Access challenge, axe, and mobile rendering on the standard HTTPS URL.
- [x] Record the deployment in `docs/deployment-cloudflare.md`.

## Blockers

- Cloudflare processes are not supervised by systemd; restart commands are in
  `docs/deployment-cloudflare.md`.
- Access currently allows one owner email; add members before sharing.
- SMTP uses local Mailpit for the pilot; configure a real provider before
  inviting outside users.
