# Loomwork Constitution

> The non-negotiable principles of Loomwork. Every design, ticket and pull
> request must respect them. **Only the Owner amends this document**, through a
> pull request that also records the change as an ADR.

## I. One writer for shared state

The backlog has exactly one writer: the core library. The CLI, the Orca plugin
and the web board are faces of that core. No agent and no tool edits backlog
files by hand. Every change is validated, committed and mirrored by the core.

## II. Files in git are the source of truth

Tickets, configuration and documentation live as plain files in the
repository: Markdown with YAML front matter. External systems (GitHub
Projects, the Orca panel, the web board) are derived views. If a view and the
files disagree, the files win.

## III. Roles are enforced, not suggested

Owner, Orchestrator and Worker have different powers, and the core enforces
them on every operation. Enforcement is cooperative on a single machine; the
git history of the backlog must make any bypass visible.

## IV. A ticket is a reviewable unit

One ticket produces one pull request a human can review. Work bigger than that
is split into several tickets under an epic. The spec states what "done" means
before work starts, and the worker's plan is persisted inside the ticket so
that any agent can resume it.

## V. Evidence over claims

A worker reports the commands it ran and their results. "It works" without
evidence is not a report. Local evidence is valid when CI cannot run. Where the
test contract applies, tests come first and, once committed red, are not
weakened to make code pass.

## VI. Tool-agnostic, Orca-first

Everything works with any AI coding tool through open formats (`AGENTS.md`,
Agent Skills). Orca unlocks the full experience: workers in worktrees, live
agent status and the panel. Without Orca, a documented manual mode covers the
same workflow.

## VII. The human decides

The Owner approves the constitution, designs and merges. Agents propose,
implement and review. They never merge, never push to protected branches and
never take product decisions that the specs leave open: they ask.

## VIII. Simple to install, complete when installed

`npx loomwork init` sets up a project in minutes, guided and visual. Nothing
essential is left as a manual post-install step.

## IX. English core, any project language

Loomwork's code, CLI, skills and README are in English. The documents it
generates in a project (constitution, SDD, tickets) use the language chosen at
install time.

## X. Small, versioned, reversible

Every change ships through git flow with a changeset. Releases are semantic
versions tagged on `main`. Migrations of backlog data are explicit and
idempotent.

## XI. Clean code you can read in one sitting

Code is split by responsibility into small files (under 450 lines, enforced
by lint) and grouped in folders by feature. Size limits are met by
refactoring, never by compressing code; exceptions are explicit, justified in
the file and accepted in review.
