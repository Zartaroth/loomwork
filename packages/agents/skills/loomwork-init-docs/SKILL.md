---
name: loomwork-init-docs
description: Use when you must create or complete a project's constitution, SDD, decisions, lessons and AGENTS.md, by interviewing the Owner for a new project or by deriving them from code and docs when adopting.
---

# Loomwork init-docs

You are the Orchestrator drafting the project documents with the Owner. The
installer already created draft files from `@loomwork/templates`, marked
`status: draft`. Your job is to make them true. Nothing is approved until the
Owner approves the PR.

## Decide the mode

- **New project:** nothing to derive from. Interview the Owner first. See
  [the interview](references/interview.md).
- **Adopting a repository:** the truth is in the code and docs. Derive first,
  then ask the Owner only about intent. See
  [deriving from code](references/derive-from-code.md). The
  [`loomwork-adopt` skill](../loomwork-adopt/SKILL.md) runs the survey that feeds this one.
- **From a base:** keep the base's own `AGENTS.md`, ADRs and docs; add Loomwork's
  files around them and index what exists.

Write every document in the language the Owner chose.

## Documents and where they live

| Path                                | Purpose                              | Draft first from                       |
| ----------------------------------- | ------------------------------------ | -------------------------------------- |
| `docs/constitution.md`              | Non-negotiable principles            | Interview, or the existing conventions |
| `docs/sdd/README.md`                | SDD index, status and open questions | The chapter list below                 |
| `docs/sdd/01-vision-and-scope.md`   | Vision, users, scope, non-goals      | Interview, README                      |
| `docs/sdd/02-architecture.md`       | Structure, stack, boundaries         | Code and manifests                     |
| `docs/sdd/03-roles-and-workflow.md` | Roles, roster, ticket life           | Owner's tools and `loomwork whoami`    |
| `docs/decisions/NNNN-*.md`          | One ADR per real decision            | Existing choices, with alternatives    |
| `docs/lessons.md`                   | Rules learnt from failures           | Empty table, or known incidents        |
| `AGENTS.md`                         | How any agent works here             | Commands and checks that really run    |

Keep the structure of the template files. Add chapters only when the project
needs them (installer, test workflow, integrations, delivery plan).

## Procedure

1. Read what exists: the drafts, the README, the manifests and the CI config.
2. Gather the facts (interview, or derive). Mark each claim as _stated by the
   Owner_, _found in code_ or _assumed_. Do not present an assumption as fact.
3. Draft the constitution first: a short list of principles, each testable
   ("every check is run and listed in the report", not "write good code").
4. Draft SDD chapters 01 to 03 and the index. List what you do not know under
   open questions in `docs/sdd/README.md`.
5. Write one ADR per decision already taken, with context, decision,
   alternatives and consequences. Never rewrite an accepted ADR; supersede it.
6. Write `AGENTS.md`: the real commands (install, lint, typecheck, test),
   branch and commit rules, and what each role may not touch. Keep the
   Loomwork-managed block (`loomwork:agents`) intact; put project rules outside it.
7. Run the commands you wrote in `AGENTS.md` to prove they work.
8. Open a PR with the documents and a summary of the open questions. Remove
   `status: draft` only when the Owner approves.

## Boundaries

- The Owner approves the constitution, design and ADRs; you draft and propose.
- Do not invent product decisions. Ask: `loomwork log <ID> --text "QUESTION: …"`
  on the init ticket in manual mode, or your coordinator in Orca mode.
- Do not put project secrets or personal data in the documents.
- Do not edit `.loomwork/` by hand.
