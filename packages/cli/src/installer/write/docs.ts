import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { renderAll, type TemplateVars } from '@loomwork/templates';

export interface DocsReport {
  readonly created: string[];
  readonly skipped: string[];
}

/** Writes the template docs. A file that already exists is never touched. */
export function writeDocs(root: string, language: string, vars: TemplateVars): DocsReport {
  const report: DocsReport = { created: [], skipped: [] };
  for (const doc of renderAll({ language, vars })) {
    const target = path.join(root, doc.path);
    if (existsSync(target)) {
      report.skipped.push(doc.path);
      continue;
    }
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, doc.content, 'utf8');
    report.created.push(doc.path);
  }
  return report;
}
