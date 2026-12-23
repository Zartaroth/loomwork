import type { RosterConfig } from '@loomwork/core';
import type { Detection, DetectEnv } from '../detect/index.ts';
import type { CheckResult } from '../checks/index.ts';
import type { PromptPort } from '../prompts/index.ts';
import type { SummaryModel } from '../summary/index.ts';
import type { BacklogPort, ProjectAnswers, WriteReport } from '../write/index.ts';

export const STEP_IDS = [
  'checks',
  'mode',
  'interview',
  'tools',
  'orca',
  'roster',
  'github',
  'write',
  'summary',
] as const;
export type StepId = (typeof STEP_IDS)[number];

/** The values `--yes` and scripts can give instead of answering prompts. */
export interface InstallerFlags {
  readonly yes?: boolean;
  readonly mode?: string;
  readonly name?: string;
  readonly prefix?: string;
  readonly language?: string;
  readonly tools?: readonly string[];
}

export interface InstallerState {
  readonly detectEnv: DetectEnv;
  readonly nodeRange: string;
  readonly flags: InstallerFlags;
  /** Steps that ran, in order. */
  readonly completed: readonly StepId[];
  /** Set by a step that cannot go on; the flow ends before writing. */
  readonly stopped?: {
    readonly reason: string;
    /** The step already printed the reason: the flow does not print it again. */
    readonly reported?: boolean;
  };
  readonly checks: readonly CheckResult[];
  readonly detection: Detection | null;
  readonly mode: 'new';
  readonly project: ProjectAnswers;
  /** Agent targets (`claude`, `cursor`, …) in canonical order. */
  readonly tools: readonly string[];
  readonly orca: { readonly mode: 'orca' | 'manual' };
  readonly roster: RosterConfig;
  readonly githubHint: string | null;
  readonly written: WriteReport | null;
  readonly summary: SummaryModel | null;
}

export interface InstallerIo {
  readonly prompts: PromptPort;
  readonly out: (line: string) => void;
  readonly backlog: BacklogPort;
}

export type Step = (state: InstallerState, io: InstallerIo) => Promise<InstallerState>;
