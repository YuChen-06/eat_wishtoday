# Engineering rules

- Keep main runnable. Work in an independent worktree on a short-lived feat/*, fix/*, refactor/*, docs/*, or chore/* branch. Follow [the GitHub workflow](docs/github-workflow.md) for review, integration and releases. The tracked pre-push hook runs npm run check when enabled.
- For complex changes, keep one local ExecPlan outside Git; do not commit task logs. Record durable technical decisions in `docs/decisions.md`. ROADMAP.md is the high-level roadmap, not a task log.
- Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining; add copy only when the interface cannot convey the meaning on its own.
- Build the smallest working end-to-end slice before expanding layers. Keep components modular and responsibilities separate. Remove obsolete behavior instead of adding compatibility layers, migrations, fallbacks, or speculative configuration.
- Make architecture choices that can last; do not rely on planned replacements. Study how mature products solve the same problem, then check existing dependencies and maintained libraries before adding a package or writing a replacement. Record important decisions in docs/decisions.md.
- Before substantial cross-cutting infrastructure, perform a focused build-vs-adopt review of maintained open-source solutions: license, maintenance, security, stack fit, operational cost, and exit cost. Record only consequential decisions. Apply this to auth, email, admin, storage, upload, search, queues, observability, forms/data grids, and testing infrastructure; skip ordinary business functions and small UI components.
- Do not commit local tool state, credentials, tokens, generated dependency folders, or session transcripts.
- Run npm run check before merging, plus npm test and the affected npm run test:e2e specs when API or UI behavior changes. Review the diff before integration.
- Reference clones in refs/repos/ are research material. Pin their commits in refs/manifest.yaml and check licenses before copying any code.
