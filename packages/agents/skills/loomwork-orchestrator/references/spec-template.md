# Ticket Spec template

```markdown
### Objective

One paragraph: what exists after this ticket, and why it matters.

### Context to read

- the SDD chapters, ADRs and lessons that apply;
- the files or commands the worker must read first.

### Changes

1. Numbered, concrete changes. Name files, packages and commands.

### Scope

- **May edit:** paths and configuration the ticket may touch.
- **Must not:** what belongs to other tickets, and files that stay unchanged.

### Done when

- [ ] AC1 — Given …, when …, then … (one observable behaviour)
- [ ] AC2 — …
- [ ] Process: red commit first; lint, typecheck and tests green; PR with a changeset.
```

Rules:

- Every acceptance criterion has an id and one observable result. A bug names
  its regression test.
- Tests are named `AC<n>: …` so the plan can map criteria to tests.
- Size S, M or L only. If you cannot say "Done when" in about six criteria, split.
- Use `<ID>` and `<PREFIX>` for ticket ids in reusable text; the project
  prefix is a configuration value, not part of a schema.
