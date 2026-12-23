# {{projectName}} constitution

*Last reviewed: {{date}}.*

## Purpose

*Say in a few lines what {{projectName}} is for and what it must never become.
Everything below serves this purpose.*

The principles below are non-negotiable. A change that breaks one is rejected
in review, however useful it looks. The agents working on {{projectName}} read
this file before they change anything.

## Principles

*Number every principle, keep each one short and checkable, and say what a
reviewer looks at to enforce it. The three below are examples: keep, rewrite or
replace them.*

### I. Quality

*Example.* Code is small, named for what it does and organised by feature.
A change is not done while lint or typecheck fail.

*Enforced by:* `<command or review rule>`.

### II. Tests

*Example.* Every bug gets a regression test and every feature gets acceptance
tests, written before the code. A test is never weakened or skipped to make a
change pass.

*Enforced by:* `<command or review rule>`.

### III. Security

*Example.* Secrets never live in the repository, input from outside is
validated at the boundary, and dependencies are added deliberately.

*Enforced by:* `<command or review rule>`.

### IV. `<Your principle>`

*Add as many as the project needs, and no more than it can enforce.*

## Amending this constitution

Only the Owner changes this file, or approves a change an agent drafted. An
amendment is a pull request that states which principle changes and why,
records the decision in an ADR under [`docs/decisions/`](decisions/README.md),
and updates the review date above. Principles are numbered and never
renumbered: a removed principle stays in the list as *withdrawn*.
