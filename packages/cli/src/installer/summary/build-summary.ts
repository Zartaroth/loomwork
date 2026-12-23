import type { Detection } from '../detect/index.ts';
import type { WriteReport } from '../write/index.ts';
import { IMPORT_NOTE } from '../modes/index.ts';
import type { GithubSetup } from '../github/index.ts';
import type { OrcaSetup } from '../orca/index.ts';
import { installHint } from './install-hints.ts';
import { describeSetup } from './setup.ts';
import type { MissingTool, SummaryModel } from './types.ts';

export interface SummaryInput {
  readonly project: { readonly name: string; readonly prefix: string };
  readonly tools: readonly string[];
  readonly detection: Detection;
  readonly orcaMode: 'orca' | 'manual';
  readonly githubHint: string | null;
  readonly orcaSetup?: OrcaSetup;
  readonly githubSetup?: GithubSetup | null;
  readonly report: WriteReport;
}

function describeOrca(detection: Detection, mode: 'orca' | 'manual'): string {
  if (!detection.orca.found) {
    return 'not found (manual mode)';
  }
  return `${detection.orca.via ?? 'found'}${detection.orca.running ? ', running' : ', not running'} (${mode} mode)`;
}

function describeGithub(detection: Detection): string {
  const { github } = detection;
  if (!github.installed) {
    return 'gh not installed';
  }
  if (!github.authenticated) {
    return 'gh not authenticated';
  }
  return github.hasProjectScope
    ? 'authenticated, project scope present'
    : 'authenticated, no project scope';
}

function missingTools(tools: readonly string[], detection: Detection): MissingTool[] {
  const found = new Set<string>(detection.tools.map((tool) => tool.tool));
  return tools.flatMap((tool) => {
    const hint = installHint(tool);
    return found.has(tool) || hint === null ? [] : [{ tool, hint: `Install ${tool}: ${hint}` }];
  });
}

function ticketNotes(report: WriteReport): string[] {
  const { tickets } = report;
  if (tickets === undefined) {
    return [];
  }
  return [
    ...(tickets.importRequested ? [IMPORT_NOTE] : []),
    ...(tickets.pullRequestsSkipped > 0
      ? [`${tickets.pullRequestsSkipped} pull requests were skipped: only issues are imported.`]
      : []),
    ...tickets.errors,
  ];
}

export function buildSummary(input: SummaryInput): SummaryModel {
  const { report } = input;
  const setup = describeSetup(
    input.orcaSetup ?? { plugin: null, automation: null },
    input.githubSetup ?? null,
  );
  const orcaFile = report.orcaYaml === 'created' ? ['orca.yaml'] : [];
  const gitignore = report.gitignore === 'unchanged' ? [] : ['.gitignore'];
  return {
    project: input.project,
    backlog: report.backlog.alreadyInitialized ? 'already-initialized' : 'created',
    created: [
      ...report.backlog.createdFiles.map((file) => `.loomwork/${file}`),
      ...report.docs.created,
      ...report.agents.created,
      ...report.agents.updated,
      ...gitignore,
      ...orcaFile,
    ],
    skipped: [
      ...report.docs.skipped,
      ...report.agents.skipped,
      ...(report.orcaYaml === 'skipped' ? ['orca.yaml'] : []),
      ...(report.base?.skipped ?? []),
    ],
    unchanged: report.agents.unchanged,
    detected: {
      tools: input.detection.tools.map((tool) => tool.tool),
      orca: describeOrca(input.detection, input.orcaMode),
      github: describeGithub(input.detection),
      packageManager: input.detection.packageManager,
    },
    missingTools: missingTools(input.tools, input.detection),
    setup: setup.lines,
    projectUrl: setup.projectUrl,
    warnings: [...(input.githubHint === null ? [] : [input.githubHint]), ...ticketNotes(report)],
    firstTicket: report.tickets?.first ?? null,
    imported: report.tickets?.imported ?? [],
    baseCopied: report.base?.copied.length ?? 0,
    nextStep:
      'Review and commit the new files (nothing outside .loomwork/ was committed). Then open your orchestrator and run its start skill.',
    report,
  };
}
