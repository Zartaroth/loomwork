import type { BacklogInitOptions, InitBacklogResult, RosterConfig } from '@loomwork/core';
import type { PackageManager } from '../detect/index.ts';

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
}
