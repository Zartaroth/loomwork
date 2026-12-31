# ADR-0011 · Changing the AI of a role

- **Status:** Proposed · **Date:** 2026-12-30

## Context

A project must survive a change of AI: the orchestrator is Claude today and may
be Codex or Antigravity tomorrow, because a limit ran out or a better model
appeared. Most of it is ready: the backlog, the documents and the skills are in
the repository and do not depend on a brand. What is missing:

- nobody tells the new AI what is in progress, and rules agreed in a chat stay
  in the private memory of the previous one;
- any Orca session in the main checkout counts as the orchestrator, so the old
  and the new one can both act;
- outside Orca, an AI that nobody identified counts as the **Owner**, because
  the main checkout without variables is taken for a human terminal;
- when a limit runs out, choosing a replacement is improvised.

The Owner wants it as simple as saying "you are now the orchestrator of this
project", but safer.

## Decision

**Workers: change the roster.** `loomwork roster set <role> <tool> [--model …]
[--effort …]` checks that the tool is known and installed, writes the roster and
generates its instructions. It applies from the next dispatch; tickets in
progress finish with the AI they have. No code is needed, because a worker only
gets power from a dispatched ticket.

**Orchestrator: a handover code.**

1. The Owner runs `loomwork handover <tool>`, or presses the button on the board.
   Only the Owner can. Loomwork checks the tool and prints a code and a
   ready-to-paste sentence: "You are the orchestrator of _project_. Run:
   `loomwork join <code>`".
2. The new AI runs `join` in the main checkout. Loomwork checks the code,
   updates the roster, regenerates the instructions, retires the sessions of the
   previous orchestrator and prints the **relay**.
3. The relay is built from the state, not from memory: role and limits, the
   documents and the skill to read, tickets in progress with their live workers,
   plans, reviews and questions that wait, and the note of the previous
   orchestrator if it left one (`loomwork handover note`).

The code works once, expires after 10 minutes, and is tied to one project, one
role and one tool. Only its hash is stored, in the local git folder, never in the
synchronised branch. A linked worktree is always a worker, so `join` is refused
there.

**Who is the orchestrator afterwards.** The role belongs to the roster's tool,
not to one session: a new session of the same tool works the next day without
another code. A retired session, or one whose tool can be recognised and is not
the roster's, can read and cannot write, and the message says how to get a
handover.

**An AI is never the Owner by accident.** Outside Orca, a process with the known
marker of an AI tool does not become `owner`. It is the orchestrator if its tool
is the roster's, and read-only otherwise. A terminal without markers is still
the Owner. `LOOMWORK_ROLE` stays for the tools that leave no marker.

**Substitutes.** `roster.<role>.fallback` lists the replacements in order. When a
limit runs out, Loomwork proposes the first one that is installed and the Owner
confirms. It never switches by itself. A dispatch always uses the tool, model
and effort of the roster.

**Project rules live in the project.** `workflow.merge` (`owner` by default, or
`orchestrator`) records who merges, and the generated instructions say it. The
skill tells the orchestrator to write any rule agreed in the chat into
`AGENTS.md`, not into its own memory.

## Alternatives

- **Only the sentence, without a code:** the simplest, but any AI that reads it
  in a file or an issue could take the role.
- **A permanent key per AI:** a secret to store and rotate, with no gain over a
  code that works once.
- **Binding the role to one session:** every new chat of the same AI would need a
  code, every day.
- **Switching alone when a limit runs out:** it changes who decides and what it
  costs without the Owner knowing.

## Consequences

This is a guard against mistakes, not against a hostile program: a process with
the user's permissions can edit files or change its own variables. The
documentation says so. The markers of each tool must be checked against its
documentation and kept up to date; a tool without one keeps today's behaviour
inside Orca. The handover note is synchronised with the backlog, so in a public
repository it is public, and the command warns about it.
