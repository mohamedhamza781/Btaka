# Definition of Done — A Story Is Done When ALL of These Are True

1. Every acceptance criterion has a test named `ac_<story>_<n>` that would fail if the behavior broke.
2. `npm run check` (or `node ./bin/governance.mjs check`) is green locally and in CI.
3. The mutation run shows no survivor in the changed files, or each survivor is explained in the PR.
4. Expected failures are values (`Result<T, E>` types); nothing expected is thrown.
5. External systems (Payment Gateway, WhatsApp/SMS, Maps) are reached only through an explicit Port & Adapter, and every adapter has a contract test.
6. No new dependency without an approved row in `docs/standards/dependencies.md`.
7. Arabic (RTL, Light Mode) UI copy and localized error messages exist for every new user-facing result, while all code/docs remain 100% technical English.
8. The reviewer subagent and one human have reviewed the diff.
9. `docs/lifecycle/progress.md` is updated; `docs/lifecycle/lessons.md` is updated if an architectural rule or trap was discovered.
