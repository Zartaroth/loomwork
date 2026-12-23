import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderAll, type TemplateVars } from '@loomwork/templates';
import { isDraftDocument, markAsDraft } from '../modes/new/index.ts';

export interface DocsReport {
  readonly created: string[];
  readonly skipped: string[];
}

export interface DocsOptions {
  /** Mark the documents under `docs/` as `status: draft`. */
  readonly draft?: boolean;
}

/** Writes the template docs. A file that already exists is never touched. */
export function writeDocs(
  root: string,
  language: string,
  vars: TemplateVars,
  options: DocsOptions = {},
): DocsReport {
  const report: DocsReport = { created: [], skipped: [] };
  for (const doc of renderAll({ language, vars })) {
    const target = path.join(root, doc.path);
    if (existsSync(target)) {
      report.skipped.push(doc.path);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    const content =
      options.draft === true && isDraftDocument(doc.path) ? markAsDraft(doc.content) : doc.content;
    writeFileSync(target, content, 'utf8');
    report.created.push(doc.path);
  }
  return report;
}
