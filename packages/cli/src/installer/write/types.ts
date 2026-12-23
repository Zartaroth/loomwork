import type { BacklogInitOptions, InitBacklogResult, RosterConfig } from '@loomwork/core';
import type { PackageManager } from '../detect/index.ts';
import type { BaseReport, TicketsReport } from '../modes/types.ts';

/** What the write step needs from the backlog: the core `init`, injected. */
export interface BacklogPort {
  init(options: BacklogInitOptions): Promise<InitBacklogResult>;
}

export interface ProjectAnswers {
  readonly name: string;
  readonly prefix: string;
  readonly language: string;
}

export interface WriteInput {
  readonly root: string;
  readonly project: ProjectAnswers;
  /** Selected agent tools (`claude`, `cursor`, …). */
  readonly tools: readonly string[];
  readonly roster: RosterConfig;
  readonly orcaMode: 'orca' | 'manual';
  readonly packageManager: PackageManager | null;
  /** One paragraph for `docs/sdd/01-vision-and-scope.md`; empty renders a placeholder line. */
  readonly goal?: string;
  /** Phase names for the backlog; empty keeps the default phase. */
  readonly phases?: readonly string[];
  /** New mode: documents under `docs/` get `status: draft` frontmatter. */
  readonly draftDocs?: boolean;
}

export type FileOutcome = 'created' | 'updated' | 'unchanged';

export interface WriteReport {
  readonly backlog: {
    readonly alreadyInitialized: boolean;
    readonly createdFiles: readonly string[];
  };
  readonly docs: { readonly created: readonly string[]; readonly skipped: readonly string[] };
  readonly agents: {
    readonly created: readonly string[];
    readonly updated: readonly string[];
    readonly unchanged: readonly string[];
    /** Existing files without the generated header: left alone. */
    readonly skipped: readonly string[];
  };
  readonly gitignore: FileOutcome;
  readonly orcaYaml: 'created' | 'skipped' | 'not-applicable';
  /** From a base: what was copied. Set by the write step before the docs. */
  readonly base?: BaseReport;
  /** First ticket and imports: set by the write step after the backlog exists. */
  readonly tickets?: TicketsReport;
}
