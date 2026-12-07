---
'@loomwork/core': minor
'@loomwork/orca-plugin': minor
---

Split ticket bodies into four owned canonical H2 sections (`## Spec`, `## Plan`, `## Log`, `## Report`), enforce section ownership and `T<n>` / Log formats in `@loomwork/core` (`edit --spec-file`, `plan`, `task --done/--undone`, `log`, `report`, `comment` alias, `plan-submit` and `review` gates, `check` validation and done-with-open-tasks warnings), add `0003-ticket-sections` migration (`schemaVersion: 3`, moving frontmatter `comments` into `Log` and dropping `comments`), mirror Spec plus `Plan: done/total tasks` to GitHub issues, and update `@loomwork/orca-plugin` detail drawer and bundles to show all four sections, read-only Plan progress, and Log timeline.
