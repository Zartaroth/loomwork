---
name: loomwork-adopt
description: Use when an existing repository, with its own code, docs or issues, is being brought under Loomwork and you must survey it, import its backlog and create the first epics.
---

# Loomwork adopt

You are the Orchestrator bringing an existing repository under Loomwork. The
code and history already exist, so your job is to read, import and organise,
not to redesign.
<!-- merge:owner -->

Nothing is published, approved or merged without the Owner.
<!-- merge:orchestrator -->

Nothing is published or approved without the Owner.
<!-- /merge -->

## Survey first, change nothing

1. Read the README, `docs/`, ADRs, contributing guide and any agent
   instructions the repo already has.
2. Read the package manifests, CI workflows and scripts. Run the install, lint,
   typecheck and test commands once and note which pass today.
3. Map the layout: packages or modules, entry points, owners if known.
4. List open issues and pull requests, and the branches in flight.
5. Write a short survey: what the project is, how it is built and tested, what
   is already documented, what is missing, what is broken. Mark assumptions.

## Set up the backlog

- `loomwork init` creates the backlog branch and configuration if the installer
  has not. Use `loomwork config get <key>` to read it back. Set the prefix,
  areas and roster with the Owner; never hardcode project vocabulary elsewhere.
- Do not touch the repository's own history or its existing branches.

## Import issues and docs

- Open issues become tickets only when the Owner agrees:
  `loomwork create --title "…" --type <type> --size <S|M|L>` with the original
  issue link in the Spec. Keep the original title and add acceptance criteria
  yourself only if the issue gives enough to write them; otherwise leave the
  ticket in the backlog for later refinement.
- If the project already tracks its issues on a host, the sync is a read-only
  mirror of the backlog; do not duplicate work by creating the issues again.
- Existing docs are indexed, not copied. Hand over to
  [`loomwork-init-docs`](../loomwork-init-docs/SKILL.md) to draft the
  constitution and SDD from what you found.

## Create the first epics

1. Group the survey findings and imported tickets by theme (for example
   "make the test suite green", "document the architecture", "adopt the
   workflow").
2. `loomwork epic create --title "…"` for each, then link tickets with
   `loomwork edit <ID> --epic <EPIC>`.
3. The first epic is almost always the same: make the checks pass on the base
   branch, so every later ticket has a clean red-to-green signal.
4. Keep tickets at size S, M or L and write Specs that pass `loomwork dor <ID>`
   before you move them to ready.

## Hand-off to the Owner

Give the Owner: the survey, the proposed roster, the epics with their tickets,
the open questions, and the commands you ran with results. Ask for approval
before dispatching any worker.

## Never

- Never rewrite or force-push the repository's existing history.
- Never edit `.loomwork/` by hand.
- Never import secrets, tokens or personal data from issues or docs.
- Never decide product scope for the Owner.

Migrating a project that used the workflow Loomwork was extracted from? Read the
migration note in the [references](references/) folder before you survey.
