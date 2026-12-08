---
'@loomwork/core': minor
'@loomwork/github': minor
'loomwork': minor
---

Extract the GitHub Projects integration into `@loomwork/github`, sync epics as parent issues with tickets linked as sub-issues (persisting `github.issue` in epic frontmatter), add language-aware Project fields including `Epic` with in-place field/label/milestone renames, and add migration `0005-english-github-fields` to translate `github.fieldIds` keys to English.
