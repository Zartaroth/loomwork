# `@loomwork/templates`

Project documents the Loomwork installer writes into a new or adopted
repository, in English and Spanish ([SDD §6.3](../../docs/sdd/06-agent-instructions.md),
[ADR-0004](../../docs/decisions/0004-hybrid-project-docs.md)).

## Templates

Sources are Markdown files under `templates/<lang>/`; `en` and `es` hold the
same files with the same heading structure:

| Target path                                                                                 | Purpose                                                           |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `docs/constitution.md`                                                                      | Purpose, numbered principles, how it is amended                   |
| `docs/sdd/README.md`, `01-vision-and-scope.md`, `02-architecture.md`, `03-delivery-plan.md` | SDD index and first chapters                                      |
| `docs/decisions/README.md`, `0000-template.md`                                              | ADR index, rules and template                                     |
| `docs/lessons.md`                                                                           | Empty lessons table                                               |
| `AGENTS.md`                                                                                 | Project-owned instructions plus the empty `loomwork:agents` block |

Placeholders are `{{projectName}}`, `{{ticketPrefix}}`, `{{language}}`,
`{{packageManager}}` and `{{date}}`.

## Usage

```ts
import { listTemplates, renderAll, renderTemplate } from '@loomwork/templates';

const vars = {
  projectName: 'Acme',
  ticketPrefix: 'ACM',
  language: 'es',
  packageManager: 'pnpm',
  date: '2026-12-22',
};

listTemplates(); // repo-relative target paths
renderTemplate('AGENTS.md', { language: 'es', vars });
renderAll({ language: 'es', vars }); // [{ path, content }, …]
```

`es` renders Spanish and any other language renders English. A placeholder
without a value throws `MissingTemplateVariableError`, which lists the names.

## Generated module

`src/templates.generated.ts` holds the sources as strings so consumers read no
files. After editing anything under `templates/`:

```bash
pnpm --filter @loomwork/templates run build
pnpm --filter @loomwork/templates run templates:check   # same as bundle:check; fails on drift
```
