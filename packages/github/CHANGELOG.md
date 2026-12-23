# @loomwork/github

## 0.2.2

### Patch Changes

- @loomwork/core@0.2.2

## 0.2.1

### Patch Changes

- @loomwork/core@0.2.1

## 0.2.0

### Patch Changes

- Updated dependencies [09c2fea]
- Updated dependencies [8e08cb2]
- Updated dependencies [739fb68]
  - @loomwork/core@0.2.0

## 0.1.0

### Minor Changes

- 2529927: Extract the GitHub Projects integration into `@loomwork/github`, sync epics as parent issues with tickets linked as sub-issues (persisting `github.issue` in epic frontmatter), add language-aware Project fields including `Epic` with in-place field/label/milestone renames, and add migration `0005-english-github-fields` to translate `github.fieldIds` keys to English.

### Patch Changes

- a7a0c41: `loomwork sync --init` now takes `.sync.lock` like `sync` does, so a background sync can no longer run in the middle of an init. Init waits for a running sync (up to 60 s), exits non-zero with a "sync is running" message on timeout, and runs one sync pass for requests coalesced meanwhile. `--dry-run` takes no lock.
- a937f38: User-facing messages now tell people to run `loomwork …` instead of `pnpm lw …`, and the generated `.loomwork/README.md` uses English placeholders (`<PREFIX>`).
- Updated dependencies [fab97b7]
- Updated dependencies [666de75]
- Updated dependencies [ab6041b]
- Updated dependencies [5baf232]
- Updated dependencies [c186e06]
- Updated dependencies [e735ffa]
- Updated dependencies [c74497e]
- Updated dependencies [ca08495]
- Updated dependencies [99deb0d]
- Updated dependencies [d6612f5]
- Updated dependencies [a69ab64]
- Updated dependencies [f7cbd48]
- Updated dependencies [ddb9064]
- Updated dependencies [8fc3ca0]
- Updated dependencies [c535d88]
- Updated dependencies [4d794b6]
- Updated dependencies [bbf8961]
- Updated dependencies [5255ff3]
- Updated dependencies [b728172]
- Updated dependencies [2f02001]
- Updated dependencies [ce7e58b]
- Updated dependencies [2529927]
- Updated dependencies [764cd02]
- Updated dependencies [b089c89]
- Updated dependencies [108f561]
- Updated dependencies [a7a0c41]
- Updated dependencies [a937f38]
- Updated dependencies [40fec3e]
  - @loomwork/core@0.1.0
