import type { DetectEnv } from '../detect/index.ts';
import { checksStep } from './checks-step.ts';
import { externalSetupStep } from './external-setup-step.ts';
import { githubStep } from './github-step.ts';
import { interviewStep } from './interview-step.ts';
import { modeStep } from './mode-step.ts';
import { orcaStep } from './orca-step.ts';
import { orcaSyncStep } from './orca-sync-step.ts';
import { rosterStep } from './roster-step.ts';
import {
  NO_EXTERNAL_PLAN,
  STEP_IDS,
  type InstallerFlags,
  type InstallerIo,
  type InstallerState,
  type Step,
  type StepId,
} from './state.ts';
import { summaryStep } from './summary-step.ts';
import { toolsStep } from './tools-step.ts';
import { writeStep } from './write-step.ts';

export const STEPS: Readonly<Record<StepId, Step>> = {
  checks: checksStep,
  mode: modeStep,
  interview: interviewStep,
  tools: toolsStep,
  orca: orcaStep,
  roster: rosterStep,
  'orca-sync': orcaSyncStep,
  github: githubStep,
  write: writeStep,
  'external-setup': externalSetupStep,
  summary: summaryStep,
};

export interface InstallerOptions {
  readonly detectEnv: DetectEnv;
  readonly flags: InstallerFlags;
  readonly io: InstallerIo;
  /** `engines.node` of the CLI package. */
  readonly nodeRange: string;
}

function initialState(options: InstallerOptions): InstallerState {
  return {
    detectEnv: options.detectEnv,
    nodeRange: options.nodeRange,
    flags: options.flags,
    completed: [],
    checks: [],
    detection: null,
    mode: 'new',
    project: { name: '', prefix: '', language: 'en' },
    goal: '',
    phases: [],
    baseSource: null,
    survey: null,
    importIssues: false,
    tools: [],
    orca: { mode: 'manual' },
    roster: {},
    external: NO_EXTERNAL_PLAN,
    orcaSetup: { plugin: null, automation: null },
    githubHint: null,
    githubSetup: null,
    written: null,
    summary: null,
  };
}

/** Runs the steps in order; a step that sets `stopped` ends the flow. */
export async function runInstaller(options: InstallerOptions): Promise<InstallerState> {
  let state = initialState(options);
  for (const id of STEP_IDS) {
    state = await STEPS[id](state, options.io);
    state = { ...state, completed: [...state.completed, id] };
    if (state.stopped !== undefined) {
      if (state.stopped.reported !== true) {
        options.io.out(`✖ ${state.stopped.reason}`);
      }
      break;
    }
  }
  return state;
}
