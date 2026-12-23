import type { GithubSetup } from '../github/index.ts';
import { describeAutomation, describePlugin, type OrcaSetup } from '../orca/index.ts';

export interface SetupNotes {
  /** What the Orca and GitHub steps did, one line each. */
  readonly lines: readonly string[];
  readonly projectUrl: string | null;
}

/** The Orca and GitHub results as summary lines (the plugin approval stays a warning). */
export function describeSetup(orca: OrcaSetup, github: GithubSetup | null): SetupNotes {
  const lines: string[] = [];
  if (orca.plugin !== null) {
    lines.push(...describePlugin(orca.plugin).map((line) => line.replace(/^[✔!-] /, '')));
  }
  if (orca.automation !== null) {
    lines.push(...describeAutomation(orca.automation).map((line) => line.replace(/^[✔!-] /, '')));
  }
  if (github?.status === 'initialized') {
    lines.push(`GitHub Project: ${github.projectUrl ?? 'created'}`);
  } else if (github?.status === 'failed') {
    lines.push(`GitHub Project not created: ${github.reason ?? 'unknown error'}`);
  }
  return { lines, projectUrl: github?.projectUrl ?? null };
}
