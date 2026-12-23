# ADR-0006 · Changesets with git flow

- **Status:** Proposed · **Date:** 2026-12-06

## Decision
- Work in `feature/*` from `develop`, merged by PR.
- `release/*` branches cut versions with Changesets (version bumps and
  CHANGELOG), merged to `main` and tagged `vX.Y.Z`; `hotfix/*` from `main`.
- Every user-facing PR carries a changeset.
- Pushing directly to `main` or `develop` is blocked by a `pre-push` hook, since
  the free plan has no branch protection.

## Alternatives
- **release-please:** depends on GitHub Actions minutes.
- **Manual tags:** they get forgotten.
