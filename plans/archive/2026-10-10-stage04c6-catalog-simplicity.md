# Stage 04C.6 — Catalog Simplicity & UI Density

## Goal
Improve student and Admin typography/density, offer a bounded local text-size preference, make pricing semantics explicit (`fixed`/`variable`), simplify common catalog entry, and ship an authorized human-readable CSV v2 template while preserving CSV v1 imports.

## Constraints
- Baseline: `9fc39e7`; no network/infra investigation unless changed code regresses it.
- Keep existing Admin/RBAC, schedule/exception history, CSV parser/stringifier, ~148 Offering fixture, and production data semantics.
- Existing Offerings migrate to `fixed`, including those without a current price.
- Do not begin Stage 04D community/review/ranking.

## Work
1. Add local text-size choice to existing appearance preferences and Admin header quick appearance control; server-derived principal returns only whether any live Admin capability exists.
2. Add `pricing_mode` to Offering, contracts and every public/admin serializer; preserve price history when fixed becomes variable; update quality rule and CSV import/export v1/v2 normalization.
3. Provide scoped v2 template download with readable hierarchy and stable Stall ID; template/export are UTF-8 CSV with BOM and formula-safe text.
4. Reduce Admin/Account density, progressively disclose schedule/exception editing, add common-path catalog entry when editing a Stall.
5. Add synthetic variable-price self-service example without fabricating a price; update current docs and generated OpenAPI.
6. Run focused API/UI/DB tests, full gates, and inspect 320/430/1280 renders plus browser/API logs where runtime permits. Review the diff with Ponytail review/audit.

## Validation
- `npm run check`, `npm test` (113), `npm run build`, API spec check, E2E (75 passed, 1 WebKit skip), and `git diff --check` pass.
- Reviewed Admin screenshots at 1280 (catalog), 1280 (import preview), 1440 (Data Quality), and 1920 (Audit); reviewed mobile Explore and History screenshots. Import smoke saw no browser console error, page error, or HTTP 5xx; E2E printed only Node `NO_COLOR`/`FORCE_COLOR` warnings.
- Text-size layout smoke uses 640 CSS px as an effective-width proxy for a 1280px viewport at 200% zoom; native browser zoom and text-spacing override were not available in this harness.
- Ponytail review found and fixed two contract edges: CSV row `schemaVersion` must match header version; changing fixed to variable cancels future scheduled price rows while retaining history and records cancellation count in audit.

## Merge
- Merged and pushed `654ea1d39b9770712459ff5630c65d791976277f` to GitLab `main` (fast-forward from `9fc39e7ccf9cc090f785d70b70dd55175874ae51`).
- Archived this plan in follow-up docs commit `7fe2e4e8238ab839ac6d27a6fe617c445289ec7c`; GitLab main matches.
- Canonical preview rebuilt and restarted after plan archival; migration status `14/14`; `preview:smoke` and `dev:doctor` passed. Runtime DB identity remained the synthetic `eat_stage03_dev` target. Student and Admin alias runtime revision and DB target matched; Admin alias root redirected to `/admin`.
- 200% effective-width browser zoom, text-spacing override, and WebKit remain unverified; the WebKit E2E is skipped because its browser is unavailable.
