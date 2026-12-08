# `@loomwork/github`

Read-only GitHub Projects v2 and Issues mirror for Loomwork backlogs.

## What it does

- **Project v2 sync (`runGithubSyncInit`, `runGithubSync`)**: creates or adopts the configured GitHub Project v2, links it to the repository, and keeps seven fields up to date (`State`, `Phase`, `Role`, `Size`, `Priority`, `Areas`, `Epic` — or their Spanish equivalents when `project.language` is `es`). Existing fields recorded in `github.fieldIds` are renamed in place via `updateProjectV2Field`.
- **Epics as parent issues**: creates or adopts `[<EPIC-ID>] <title>` issues with label `type:epic` (storing `github.issue` on the epic frontmatter without adding epics to the Project board), links each ticket issue as a sub-issue of its epic, moves the link when a ticket changes epic, and closes/reopens the epic issue with the epic lifecycle.
- **Labels & milestones**: maintains `type:*`, `area:*`, and `role:*` labels (renaming legacy `tipo:*` labels in place) and one milestone per phase (`Phase N · <name>` / `Fase N · <name>`, renamed in place by milestone number).
- **Inbound rule**: checks linked pull requests and transitions merged PRs from `in-review` → `done` as `system`.
- **Concurrency & zero runtime deps**: uses the `.loomwork/.sync.lock` coalescing lock from `@loomwork/core`, adopts existing `[<PREFIX>-NNNN]` / `[EPIC-NN]` issues, and calls GitHub REST & GraphQL APIs using Node's built-in `fetch` and `gh auth token`.

## Source layout

- `port/` — `GitHubPort` interface and domain-neutral GitHub DTOs
- `adapter/` — `FetchGitHubAdapter`, HTTP client, and GraphQL queries/mutations (projects + sub-issues)
- `mapping/` — language-aware field specs, label builders, issue snapshots/diffs, and item field updates
- `epics/` — epic issue mapping and sub-issue parent/child reconciliation
- `pr/` — merged PR inbound transitions and issue/milestone indexing
- `init/` — `runGithubSyncInit` and in-place field/label/milestone initialization
- `sync/` — `runGithubSync`, sync lock coalescing, and per-ticket sync
- `test-support/` — in-memory `FakeGitHubPort` double for unit and CLI integration tests
