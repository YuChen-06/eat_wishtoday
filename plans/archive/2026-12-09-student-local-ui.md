# Student local UI

- [x] Verify the GitHub baseline and inspect the running student pages and prior screenshots.
- [x] Remove the student account, favorite and sync paths while retaining anonymous history and the independent admin workspace.
- [x] Finish the student layout, local settings, and scoped public menu recovery.
- [x] Run isolated verification and review rendered images at 320, 390 and 430 px in light and dark with standard and large text.

The student shell uses `credentials: 'omit'` for public API JSON. `/admin` continues to use the independent admin session. Anonymous local history retains Offering snapshots. Clearing history atomically removes this school's anonymous records and pending decisions. Resetting dining preferences changes campus and daily exclusions only.

`npm run check` passed. `npm test -- --maxWorkers=1` passed all 135 tests against disposable PostgreSQL. The E2E runner built the application and passed 89 Chromium tests, including Admin authentication and the offline/private cache boundary. WebKit was skipped because the host lacked the browser's shared libraries.
