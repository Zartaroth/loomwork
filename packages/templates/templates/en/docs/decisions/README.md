# Architecture decision records

Decisions that shape {{projectName}} and would be costly to reverse live here,
one file per decision, numbered in the order they were taken.

## Rules

1. Copy [`0000-template.md`](0000-template.md) to the next free number and a
   short name: `0007-use-postgres.md`.
2. An ADR starts as *proposed*. The Owner accepts it, and from then on it is
   **never rewritten**.
3. To change a decision, write a new ADR that *supersedes* the old one, and
   mark the old one *superseded by NNNN*. Typos and broken links may be fixed.
4. Every ADR states context, decision, alternatives and consequences.
5. Link the ADR from the SDD chapter it affects.

## Index

| # | Decision | Status |
|---|---|---|
| *0001* | *[Title](0001-title.md)* | *Accepted* |
