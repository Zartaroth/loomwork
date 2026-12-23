import type { Survey } from '../types.ts';

function list(title: string, items: readonly string[], empty: string): string[] {
  return [
    `**${title}**`,
    ...(items.length === 0 ? [`- ${empty}`] : items.map((i) => `- ${i}`)),
    '',
  ];
}

/** The survey as Markdown, for the first ticket's Spec. */
export function formatSurvey(survey: Survey): string[] {
  const scripts = Object.entries(survey.scripts).map(
    ([name, command]) => `\`${name}\`: \`${command}\``,
  );
  return [
    ...list('Stack', survey.stack, 'No known manifest found.'),
    ...list(
      'Manifests',
      survey.manifests.map((m) => `\`${m}\``),
      'None.',
    ),
    ...list(
      'Docs found',
      survey.docs.map((d) => `\`${d}\``),
      'No README or docs.',
    ),
    ...list(
      'ADRs found',
      survey.adrs.map((d) => `\`${d}\``),
      'No ADR folder.',
    ),
    ...list('Test, lint, typecheck and build scripts', scripts, 'None in package.json.'),
  ];
}
