# Development consolidation: core refactor and internal contracts

## Scope

- establish one thin Web JSON request client for shared headers, RFC 9457 error parsing, ETag, and cache metadata;
- use generated contract types for CustomPool Web DTOs;
- reuse the existing Admin authorization module for school-wide permission checks;
- centralize repeated Offering price display semantics;
- preserve route behavior, database migrations, and external API paths.

## Evidence

- `apps/web/src/api.ts`, `custom-pools-api.ts`, `AdminPage.tsx`, `AdminOfferingDetails.tsx`, and `CatalogMediaManager.tsx` each had near-identical fetch wrappers;
- CustomPool Web types duplicated the already canonical TypeBox shapes in `packages/contracts`;
- school-wide `catalog.edit` SQL was duplicated in contributions and CSV import;
- Offering price labels differed between product and CustomPool screens.

## Verification

- baseline: `npm test`, `npm run build`;
- changed gates: `npm run typecheck`, `npm test`, `npm run check`, `npm run build`, `npm run test:e2e`, `git diff --check`;
- review dependency direction and changed callers before merge.

## Exit

No schema or migration change. Archive after branch review and fast-forward merge.
