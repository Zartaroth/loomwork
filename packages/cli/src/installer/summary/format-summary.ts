import type { SummaryModel } from './types.ts';

function section(title: string, items: readonly string[]): string[] {
  return items.length === 0 ? [] : ['', `${title}:`, ...items.map((item) => `  ${item}`)];
}

export function formatSummary(summary: SummaryModel): string {
  const backlog =
    summary.backlog === 'created'
      ? 'Backlog initialized in .loomwork/'
      : 'Backlog already initialized (.loomwork/)';
  const lines = [
    `Loomwork installed for ${summary.project.name} (${summary.project.prefix})`,
    backlog,
    ...section('Created', summary.created),
    ...(summary.baseCopied > 0 ? ['', `Copied ${summary.baseCopied} files from the base.`] : []),
    ...(summary.firstTicket === null
      ? []
      : ['', `First ticket: ${summary.firstTicket.id} ${summary.firstTicket.title}`]),
    ...(summary.imported.length === 0
      ? []
      : [
          '',
          `Imported ${summary.imported.length} open issues as proposals: ${summary.imported
            .map((entry) => `${entry.id} (#${entry.issue})`)
            .join(', ')}`,
        ]),
    ...section('Skipped (already existed, left untouched)', summary.skipped),
    ...section('Unchanged', summary.unchanged),
    '',
    'Detected:',
    `  AI tools: ${summary.detected.tools.join(', ') || 'none'}`,
    `  Orca: ${summary.detected.orca}`,
    `  GitHub: ${summary.detected.github}`,
    `  Package manager: ${summary.detected.packageManager ?? 'unknown'}`,
    ...section(
      'Chosen tools that are not installed',
      summary.missingTools.map((missing) => missing.hint),
    ),
    ...section('Setup', summary.setup),
    ...section('Notes', summary.warnings),
    '',
    `Next: ${summary.nextStep}`,
  ];
  return lines.join('\n');
}
