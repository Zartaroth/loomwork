# Interview for a new project

Ask a few questions at a time, wait for the answers, and write them down in the
documents as you go. Offer a default when the Owner is unsure.

## Round 1: the project

1. What is it, in one paragraph? Who uses it?
2. What is out of scope for now?
3. Language of the documents and tickets.
4. Ticket prefix (for example `ABC`) and whether there are phases.

## Round 2: principles (constitution)

1. What must never happen (data loss, unreviewed merges, secrets in the repo)?
2. What evidence do you want with every change (tests, checks, screenshots)?

<!-- merge:owner -->

3. Who approves what? (Normally: the Owner approves designs and merges.)

<!-- merge:orchestrator -->

3. Who approves what? (The Owner approves designs; the Orchestrator merges.)

<!-- /merge -->

## Round 3: architecture and tooling

1. Stack, repository layout, hosting.
2. Commands for install, lint, typecheck and test; which are slow.
3. Branch model and release process.

## Round 4: roles

1. Which tools and models are available for orchestrator, builder, solver and
   runner? Orca mode or manual mode?
2. Which areas are critical enough to need a separate tester?

## After the interview

Read the answers back as a short list and ask for corrections before drafting.
Record anything unanswered under open questions in the SDD index.
