import { checkAgentFiles, generateAgentFiles, resolveTools } from '@loomwork/agents';
import type { AgentsContext } from './context.ts';

/** A role whose tool has instructions that are not generated yet. */
export interface RosterGap {
  readonly role: string;
  readonly tool: string;
}

/**
 * The roles whose tool maps to a target with at least one missing generated file.
 * `missing` is the `missing` list of an `agents check` over the selected tools.
 */
export function findRosterGaps(context: AgentsContext, missing: readonly string[]): RosterGap[] {
  const missingFiles = new Set(missing);
  const gaps: RosterGap[] = [];
  for (const { role, tool } of context.roster) {
    const [target] = resolveTools({ rosterTools: [tool] }).tools;
    if (target === undefined) {
      continue;
    }
    const files = generateAgentFiles({
      tools: [target],
      agentsMd: null,
      aiderConfig: null,
      templateVars: context.templateVars,
      merge: context.merge,
    });
    if (files.some((file) => missingFiles.has(file.path))) {
      gaps.push({ role, tool });
    }
  }
  return gaps;
}

/** The gaps of the project as it is on disk, for the selection `agents sync` would use. */
export function rosterGapsOnDisk(context: AgentsContext): RosterGap[] {
  const { missing } = checkAgentFiles({
    root: context.root,
    tools: context.selection.tools,
    templateVars: context.templateVars,
    merge: context.merge,
  });
  return findRosterGaps(context, missing);
}
