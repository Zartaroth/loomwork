import path from 'node:path';
import { deriveTicketPrefix } from '@loomwork/core';
import { IMPORT_NOTE, parsePhases, scanRepo } from '../modes/index.ts';
import type { InstallerIo, InstallerState, Step } from './state.ts';

type Partial_ = Partial<InstallerState>;

/** New: what the project is for, and its phases (empty: decide later). */
async function askNewProject(state: InstallerState, io: InstallerIo): Promise<Partial_> {
  const goal = (
    await io.prompts.text({
      id: 'goal',
      message: 'In one paragraph: what is this project for? (empty: write it later with the Owner)',
      initial: state.flags.goal ?? '',
    })
  ).trim();
  const phases = parsePhases(
    await io.prompts.text({
      id: 'phases',
      message: 'Phases, separated by commas (empty: decide later)',
      initial: state.flags.phases ?? '',
    }),
  );
  return { goal, phases };
}

/** Base and Adopt: the opt-in import of open issues, with what approving one does. */
async function askImport(state: InstallerState, io: InstallerIo): Promise<boolean> {
  if (state.flags.importIssues !== undefined) {
    return state.flags.importIssues;
  }
  if (state.detection?.github.installed === false) {
    return false;
  }
  return io.prompts.confirm({
    id: 'import.issues',
    message: `Import the open GitHub issues as proposals? ${IMPORT_NOTE}`,
    initial: false,
  });
}

/** Step 3: name, language and prefix, then what each mode needs to know. */
export const interviewStep: Step = async (state, io) => {
  const name = (
    await io.prompts.text({
      id: 'name',
      message: 'Project name',
      initial: state.flags.name ?? path.basename(state.detectEnv.root),
    })
  ).trim();
  const language = (
    await io.prompts.text({
      id: 'language',
      message: 'Language for docs and tickets (en, es or a BCP 47 tag)',
      initial: state.flags.language ?? 'en',
    })
  ).trim();
  const prefix = (
    await io.prompts.text({
      id: 'prefix',
      message: 'Ticket prefix',
      initial: state.flags.prefix ?? deriveTicketPrefix(name),
    })
  ).trim();
  const next: InstallerState = { ...state, project: { name, language, prefix } };
  if (state.mode === 'new') {
    return { ...next, ...(await askNewProject(state, io)) };
  }
  const importIssues = await askImport(state, io);
  if (state.mode === 'adopt') {
    return { ...next, importIssues, survey: scanRepo(state.detectEnv.root) };
  }
  const baseSource = (
    await io.prompts.text({
      id: 'base.source',
      message: 'Base: a git URL or a folder to copy',
      initial: state.flags.base ?? '',
    })
  ).trim();
  if (baseSource === '') {
    return { ...next, stopped: { reason: 'From a base needs --base <git-url|path>.' } };
  }
  return { ...next, importIssues, baseSource };
};
