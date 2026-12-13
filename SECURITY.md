# Security policy

## Supported versions

| Version | Supported |
| --- | --- |
| Latest stable `0.1.x` and current `main` | Yes |
| Older preview tags | No |

This is a small self-hosted project. Security fixes are applied to `main` and the
latest stable tag; older deployments should upgrade.

Production Admin operations are deferred in `0.1.0`. The Admin routes, Access JWT
verification, password fallback, scoped RBAC and audit remain in the code, but no
operator is provisioned and the routes do not grant production access.

## Reporting a vulnerability

Use GitHub private vulnerability reporting:

<https://github.com/YuChen-06/eat_wishtoday/security/advisories/new>

Please do not open a public issue for a vulnerability that could expose student
data, Admin access, credentials or deployment secrets. Include the affected
version or commit, reproduction steps, impact, and any suggested fix if you have
one. Never include real credentials, cookies, Tunnel tokens or production
database contents.

There is no guaranteed response or fix deadline. Reports are reviewed on a best
effort basis, and confirmed issues are fixed on `main` before a public advisory
or release note is published.

## Scope

Useful reports include unauthorized Admin or catalog access, broken Cloudflare
Access JWT verification, cross-site request or origin-check bypasses, catalog or
media data exposure, stored script injection, and credential or secret leakage.
Denial-of-service reports and issues that require a compromised device or
Cloudflare account are generally out of scope.

## Deployment responsibilities

Operators must keep `.env`, `.env.deploy`, Tunnel tokens, API tokens, database
backups and media storage private. Use HTTPS, the provided Cloudflare Access
configuration, exact origins and a current Node.js 24 runtime. The repository
contains no production credentials.
