import {
  BaseUnavailableError,
  copyBase,
  createModeTickets,
  prepareBase,
  type BaseReport,
} from '../modes/index.ts';
import { writeAll } from '../write/index.ts';
import type { InstallerIo, InstallerState, Step } from './state.ts';

/** From a base: fetch it, copy what the target does not have, clean up. */
async function copyFromBase(state: InstallerState): Promise<BaseReport | { error: string }> {
  const source = state.baseSource ?? '';
  try {
    const prepared = await prepareBase(state.detectEnv, source);
    try {
      return copyBase(prepared.directory, state.detectEnv.root, source);
    } finally {
      prepared.cleanup();
    }
  } catch (error) {
    if (error instanceof BaseUnavailableError) {
      return { error: error.message };
    }
    throw error;
  }
}

/**
 * Step 8: write. Existing files are listed as skipped, never overwritten. The base is copied
 * first so its docs win over the templates; tickets come last, once the backlog exists.
 */
export const writeStep: Step = async (state, io) => {
  const proceed = await io.prompts.confirm({
    id: 'write.confirm',
    message: 'Write the backlog, docs and agent files now?',
    initial: true,
  });
  if (!proceed) {
    return { ...state, stopped: { reason: 'Nothing written: you chose not to continue.' } };
  }
  let base: BaseReport | undefined;
  if (state.mode === 'base') {
    const copied = await copyFromBase(state);
    if ('error' in copied) {
      return { ...state, stopped: { reason: copied.error } };
    }
    base = copied;
  }
  try {
    return await writeFiles(state, io, base);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return {
      ...state,
      stopped: {
        reason: `Writing failed: ${reason}. Nothing outside the repository was changed: no Orca plugin or automation, no GitHub Project.`,
      },
    };
  }
};

async function writeFiles(
  state: InstallerState,
  io: InstallerIo,
  base: BaseReport | undefined,
): Promise<InstallerState> {
  const written = await writeAll(
    {
      root: state.detectEnv.root,
      project: state.project,
      tools: state.tools,
      roster: state.roster,
      orcaMode: state.orca.mode,
      packageManager: state.detection?.packageManager ?? null,
      goal: state.goal,
      phases: state.phases,
      draftDocs: state.mode === 'new',
    },
    io.backlog,
  );
  const tickets = await createModeTickets({
    env: state.detectEnv,
    tickets: io.tickets,
    mode: state.mode,
    written: { ...written, ...(base === undefined ? {} : { base }) },
    survey: state.survey,
    phase: state.phases.length > 0 ? 1 : undefined,
    importRequested: state.importIssues,
  });
  return { ...state, written: { ...written, ...(base === undefined ? {} : { base }), tickets } };
}
