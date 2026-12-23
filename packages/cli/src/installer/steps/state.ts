import type { RosterConfig } from '@loomwork/core';
import type { Detection, DetectEnv } from '../detect/index.ts';
import type { CheckResult } from '../checks/index.ts';
import type { GithubPort, GithubSetup } from '../github/index.ts';
import type { OrcaPort, OrcaSetup, Runner } from '../orca/index.ts';
import type { PromptPort } from '../prompts/index.ts';
import type { SummaryModel } from '../summary/index.ts';
import type { ModeId, Survey, TicketsPort } from '../modes/index.ts';
import type { BacklogPort, ProjectAnswers, WriteReport } from '../write/index.ts';

export const STEP_IDS = [
  'checks',
  'mode',
  'interview',
  'tools',
  'orca',
  'roster',
  'orca-sync',
  'github',
  'write',
  'external-setup',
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
  /** New: the one-paragraph goal. */
  readonly goal?: string;
  /** New: phase names separated by commas. */
  readonly phases?: string;
  /** From a base: a git URL or a folder. */
  readonly base?: string;
  /** Base and Adopt: import the open GitHub issues as proposals. */
  readonly importIssues?: boolean;
  /** `--no-automation` sets it to false. */
  readonly automation?: boolean;
  /** `--no-github` sets it to false. */
  readonly github?: boolean;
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
  readonly mode: ModeId;
  readonly project: ProjectAnswers;
  /** New: what the Owner wants to build (may be empty). */
  readonly goal: string;
  /** New: phase names; empty means "decide later". */
  readonly phases: readonly string[];
  /** From a base: the URL or folder. */
  readonly baseSource: string | null;
  /** Adopt: what the scan found. */
  readonly survey: Survey | null;
  /** Base and Adopt: the Owner wants the open issues imported. */
  readonly importIssues: boolean;
  /** Agent targets (`claude`, `cursor`, …) in canonical order. */
  readonly tools: readonly string[];
  readonly orca: { readonly mode: 'orca' | 'manual' };
  readonly roster: RosterConfig;
  /** What the Orca step did: plugin and automation. */
  readonly external: ExternalPlan;
  readonly orcaSetup: OrcaSetup;
  readonly githubHint: string | null;
  readonly githubSetup: GithubSetup | null;
  readonly written: WriteReport | null;
  readonly summary: SummaryModel | null;
}

/**
 * What the Orca and GitHub steps decided before writing. Nothing outside the repository is
 * touched until the write step has succeeded: the `external-setup` step carries this out.
 */
export interface ExternalPlan {
  /** Package and install the Orca plugin. */
  readonly plugin: boolean;
  /** Create the sync automation with this runner (unless one already exists). */
  readonly automation: Runner | null;
  /** Run `gh auth refresh -s project`. */
  readonly githubRefresh: boolean;
  /** Run `sync --init` once the scope is there. */
  readonly githubInit: boolean;
}

export const NO_EXTERNAL_PLAN: ExternalPlan = {
  plugin: false,
  automation: null,
  githubRefresh: false,
  githubInit: false,
};

export interface InstallerIo {
  readonly prompts: PromptPort;
  readonly out: (line: string) => void;
  readonly backlog: BacklogPort;
  /** The core ticket service; without it the modes write files but create no tickets. */
  readonly tickets?: TicketsPort;
  /** Packaging of the Orca plugin. Absent: the installer does not touch Orca. */
  readonly orca?: OrcaPort;
  /** `gh` and `sync --init`. Absent: the installer only reports GitHub. */
  readonly github?: GithubPort;
}

export type Step = (state: InstallerState, io: InstallerIo) => Promise<InstallerState>;
