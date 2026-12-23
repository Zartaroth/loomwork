import type { WriteReport } from '../write/index.ts';

export interface MissingTool {
  readonly tool: string;
  readonly hint: string;
}

export interface SummaryModel {
  readonly project: { readonly name: string; readonly prefix: string };
  readonly backlog: 'created' | 'already-initialized';
  readonly created: readonly string[];
  /** Existing files left untouched. */
  readonly skipped: readonly string[];
  readonly unchanged: readonly string[];
  readonly detected: {
    readonly tools: readonly string[];
    readonly orca: string;
    readonly github: string;
    readonly packageManager: string | null;
  };
  /** Chosen tools that were not detected on this machine. */
  readonly missingTools: readonly MissingTool[];
  readonly warnings: readonly string[];
  readonly nextStep: string;
  readonly report: WriteReport;
}
