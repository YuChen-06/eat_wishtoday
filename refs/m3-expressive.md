# M3 Expressive — design reference

Reference date: 2026-10-29. Official sources:

- https://m3.material.io/blog/building-with-m3-expressive
- https://m3.material.io/styles/shape/overview-principles
- https://m3.material.io/styles/motion/overview/how-it-works
- https://m3.material.io/components

The official site renders most guidance with JavaScript, so this note records
the principles used for this product rather than copied text or assets. No
Material component code or icon set is vendored.

## Principles used here

1. **Shape carries emphasis.** Expressive surfaces use generous, visibly
   rounded corners; shapes can differ by role (card, sheet, control) instead of
   one radius everywhere.
2. **Motion is spring-like, not linear.** Short entrance and press feedback
   with a slight overshoot reads as physical. Duration stays short enough that
   repeated decisions do not feel animated.
3. **Type is confident.** Display and result titles use tighter tracking and
   heavier weight; body and secondary text stay quiet.
4. **Controls are full-shape.** Primary actions read as pills; chips already
   use the full shape.
5. **One expressive moment per screen.** A single emphasized element — result
   title or primary action — instead of many competing accents.
6. **Reduced motion wins.** Every spring receives a `prefers-reduced-motion`
   fallback; this product already disables animation there.

## Mapping to this product

| M3 Expressive idea | Implementation |
| --- | --- |
| Shape scale | `--radius-xs/sm/md/lg/xl/full` in `apps/web/src/styles.css`; cards 20 px, sheets 28 px, controls full |
| Spring motion | `--motion-spring` for the decision result settle; press feedback scales to `.975` |
| Emphasized type | Page and result titles at 700 weight with tighter tracking |
| Bottom sheet | 28 px top corners plus a small handle, hidden for confirm dialogs |
| Restraint | No new palette, no expressive color flood; near-white light theme and existing accents stay |

## Not adopted

- No Material Web components or Roboto dependency; the app keeps its system
  font stack and Radix primitives.
- No animated shape morph between routes or continuously moving background.
- No color extraction or dynamic color; campus and accent choices remain
  user-selected.
