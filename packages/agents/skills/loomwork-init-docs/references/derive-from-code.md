# Deriving documents from code and docs

Use when adopting. Facts come from the repository; the Owner only confirms
intent.

## Sources, in order

1. README, existing `docs/`, ADRs, contributing guide, `AGENTS.md` or similar.
2. Package manifests, lockfiles, CI workflows and scripts: the real commands.
3. Directory layout and entry points: the real architecture.
4. Git history and open issues: how the team works and what is in flight.

## Rules

- State only what you saw, and cite where (file path). Anything else is an
  assumption: label it and put it under open questions.
- Keep the project's existing documents. Index them in the SDD instead of
  copying or replacing them.
- Where code and docs disagree, report both and ask which is right; do not pick.
- An ADR records a decision that already exists in the code (for example the
  chosen framework). If you cannot find the reasoning, say so in the ADR.
- The constitution needs the Owner's words. Propose principles from the
  conventions you found (checks in CI, review rules), and ask the Owner to
  confirm or strike each one.

## Output

A PR with the drafts, a list of confirmed facts, and a list of open questions
for the Owner.
