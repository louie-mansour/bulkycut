# CLAUDE.md

## Code style

- **Order code top-down by abstraction.** Within a file, put the public types first, then the exported entry function, then its errors, then the internals it uses, with the lowest-level helpers at the bottom. A file should read from *what it does* down to *how it does it*.
  - Write helpers as `function` declarations, not `const` arrows. Declarations are hoisted, so module-level values (e.g. a Zod schema) can call helpers defined below them; a `const` helper would throw a temporal-dead-zone error at load.
  - See `src/config.ts` for the pattern.
- **Comment only what's surprising.** Write a comment only when the code alone would mislead or puzzle a reader: a non-obvious constraint, a workaround, a gotcha, or a *why* that isn't visible. Don't comment routine code, restate what the code says, or label sections.
