import type { BaseReport } from '../types.ts';

const MAX_LISTED = 40;

function isDocument(file: string): boolean {
  return (
    file === 'AGENTS.md' ||
    file === 'CLAUDE.md' ||
    /^readme(\.[a-z]+)?$/i.test(file) ||
    file.startsWith('docs/') ||
    file.startsWith('adr/') ||
    file.startsWith('doc/')
  );
}

/** Markdown lines that tell the Orchestrator what the base brought. */
export function describeBase(report: BaseReport): string[] {
  const documents = report.copied.filter(isDocument);
  const listed = documents.slice(0, MAX_LISTED).map((file) => `- \`${file}\``);
  const more = documents.length - listed.length;
  return [
    ...listed,
    ...(more > 0 ? [`- … and ${more} more documents`] : []),
    ...(documents.length === 0 ? ['- No documents: only code and configuration.'] : []),
    '',
    `Copied ${report.copied.length} files in all; ${report.skipped.length} already existed here and were left untouched.`,
  ];
}
