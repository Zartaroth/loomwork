import type { TemplateVars } from '@loomwork/templates';
import { toPhaseConfigs } from '../modes/new/index.ts';
import { writeAgents } from './agents.ts';
import { writeDocs } from './docs.ts';
import { writeGitignore } from './gitignore.ts';
import { writeOrcaYaml } from './orca-yaml.ts';
import type { BacklogPort, WriteInput, WriteReport } from './types.ts';

function templateVars(input: WriteInput): TemplateVars {
  return {
    projectName: input.project.name,
    ticketPrefix: input.project.prefix,
    language: input.project.language,
    packageManager: input.packageManager ?? 'pnpm',
    date: new Date().toISOString().slice(0, 10),
    goal: input.goal ?? '',
  };
}

/**
 * The write step: backlog, docs, agent files, `.gitignore` and, in Orca mode, `orca.yaml`.
 * Nothing is overwritten and nothing outside `.loomwork/` is committed.
 */
export async function writeAll(input: WriteInput, backlog: BacklogPort): Promise<WriteReport> {
  const backlogResult = await backlog.init({
    name: input.project.name,
    prefix: input.project.prefix,
    language: input.project.language,
    roster: input.roster,
    agentsTools: input.tools,
    ...(input.phases !== undefined && input.phases.length > 0
      ? { phases: toPhaseConfigs(input.phases) }
      : {}),
  });
  const vars = templateVars(input);
  const docs = writeDocs(input.root, input.project.language, vars, {
    draft: input.draftDocs === true,
  });
  const agents = writeAgents(input.root, input.tools, vars);
  return {
    backlog: {
      alreadyInitialized: backlogResult.alreadyInitialized,
      createdFiles: backlogResult.createdFiles,
    },
    docs,
    agents,
    gitignore: writeGitignore(input.root),
    orcaYaml: writeOrcaYaml(input.root, input.orcaMode, input.packageManager),
  };
}
