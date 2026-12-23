import { buildSummary, formatSummary } from '../summary/index.ts';
import type { Step } from './state.ts';

/** Step 9: what was created, skipped and detected, and the next step. */
export const summaryStep: Step = async (state, io) => {
  if (state.written === null || state.detection === null) {
    return state;
  }
  const summary = buildSummary({
    project: state.project,
    tools: state.tools,
    detection: state.detection,
    orcaMode: state.orca.mode,
    githubHint: state.githubHint,
    orcaSetup: state.orcaSetup,
    githubSetup: state.githubSetup,
    report: state.written,
  });
  io.out(formatSummary(summary));
  return { ...state, summary };
};
