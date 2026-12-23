# ADR-0006 · Changesets with git flow

- **Status:** Proposed · **Date:** 2026-12-06

## Decision

- Work in `feature/*` from `develop`, merged by PR.
- `release/*` branches cut versions with Changesets (version bumps and
  CHANGELOG), merged to `main` and tagged `vX.Y.Z`; `hotfix/*` from `main`.
  Run `pnpm version-packages`, never bare `changeset version`: it also copies
  the plugin version into `orca-plugin.json` (LW-0052), which Orca and
  `loomwork upgrade` read.
- Every user-facing PR carries a changeset.
- Pushing directly to `main` or `develop` is blocked by a `pre-push` hook, since
  the free plan has no branch protection.

## Alternatives

- **release-please:** depends on GitHub Actions minutes.
- **Manual tags:** they get forgotten.
