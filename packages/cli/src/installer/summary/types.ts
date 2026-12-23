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
  /** What the Orca and GitHub steps did. */
  readonly setup: readonly string[];
  readonly projectUrl: string | null;
  readonly warnings: readonly string[];
  /** The first ticket, when one was created. */
  readonly firstTicket: { readonly id: string; readonly title: string } | null;
  /** Open issues imported as proposals. */
  readonly imported: ReadonlyArray<{ readonly id: string; readonly issue: number }>;
  /** From a base: how many files came from it. */
  readonly baseCopied: number;
  readonly nextStep: string;
  readonly report: WriteReport;
}
