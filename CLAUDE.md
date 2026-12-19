# CLAUDE.md

## Code style

- **Order code top-down by abstraction.** Within a file, put the public types first, then the exported entry function, then its errors, then the internals it uses, with the lowest-level helpers at the bottom. A file should read from *what it does* down to *how it does it*.
  - Write helpers as `function` declarations, not `const` arrows. Declarations are hoisted, so module-level values (e.g. a Zod schema) can call helpers defined below them; a `const` helper would throw a temporal-dead-zone error at load.
  - See `src/config/config.ts` for the pattern.
- **Name things in the vocabulary of their layer.** Use the established term, not an invented one (`findOrCreate`, not `ensureUser`).
  - Repositories: database terms: `find`, `create`, `update`, `upsert`, `delete`, `findOrCreate`.
  - Controllers: `request` and `response`.
  - Telegram code: Telegram's terms: `update`, `message`, `chat`, `update_id`.
  - Models and services: the domain language of the PRD (`entry`, `weigh-in`, `target`, `check-in`, `log_date`), not database or transport terms.
- **Comment only what's surprising.** Write a comment only when the code alone would mislead or puzzle a reader: a non-obvious constraint, a workaround, a gotcha, or a *why* that isn't visible. Don't comment routine code, restate what the code says, or label sections.
