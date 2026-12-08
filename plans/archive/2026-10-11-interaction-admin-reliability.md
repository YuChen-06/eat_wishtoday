# Interaction System & Admin Editing Reliability

## Goal

Make the current development preview safely reachable from a phone over one
stable HTTPS origin, align Admin overlays with the existing Radix UI model,
make catalog identity readable, and verify the existing canonical CSV scaffold
flow.

## Evidence and scope

- Start from `e741dfaa06c3315f2e2d9d4cf374b563ada156f2`; work on a short-lived
  feature branch and preserve incremental migration history.
- Reuse `npm run preview`; expose only the Web origin and its same-origin API
  proxy. Keep Better Auth exact-origin and CSRF checks enabled.
- Dish and Stall Offering parents are immutable after creation in the current
  catalog API. Keep that rule and show names/context instead of UUID input fields.
- Keep Radix Select for entity selection; the current catalog does not justify
  a searchable combobox dependency.
- Keep the generated Stall CSV context rows. They are ignored when both Dish
  fields are blank; partly filled rows stay validation errors.

## Implementation

- Collapse the desktop Admin sidebar to a locally persisted icon rail and keep
  one user-app exit in the sidebar.
- Use Radix Popover and DropdownMenu for the existing appearance and low-frequency
  catalog actions; keep SelectField as the shared select.
- Replace the remaining Admin/student native selects in the changed workflows.
- Show readable Dish/Stall context and localized pricing state; keep parent
  identity immutable and guarded by API validation/ETag.
- Improve CSV instructions and readable preview location without weakening
  upload limits, formula protection, or explicit preview/commit.
- Add regression coverage for scaffold/partial rows and keyboard/persistence,
  then update current docs and generated OpenAPI.

## Verification

- Run `npm run check`, focused API integration tests, and the Admin Playwright
  tests; run the full E2E gate if local database support is available.
- Restart only the canonical preview when runtime revision differs from main,
  then run smoke and `dev:accounts -- --verify`.
- Verify the HTTPS host and authentication from this host. Record separately
  whether an actually external phone/network was available.
- Review screenshots of the changed Admin states and representative student
  mobile sizes; do not claim device verification without a device.

## Status

Implementation and local QA are complete. Public HTTPS remains blocked:
Tailscale Funnel authorization was denied on this host, and the configured
preview/Auth origin remains localhost. `dev:doctor`, `preview:smoke`, and
synthetic account verification pass locally; no external-device reachability
or login was verified. Keep this plan active until an operator authorizes one
HTTPS route and external verification succeeds.

Checks run: `npm run check`, `npm test`, `npm run build`, and `npm run test:e2e`
(87 passed, one WebKit test skipped). The focused sidebar/appearance test was
rerun after adding a stable-width assertion. Screenshots reviewed from the
Admin collapse, Offering create/edit, import preview, appearance, submission,
and announcement flows, plus student Explore, Offering detail, and My
Submissions.
