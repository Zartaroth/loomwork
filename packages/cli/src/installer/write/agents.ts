import { resolveTools, syncAgentFiles } from '@loomwork/agents';
import type { TemplateVars } from '@loomwork/templates';
import type { WriteReport } from './types.ts';

/** Generates the instruction and skill files of the chosen tools with the agents sync engine. */
export function writeAgents(
  root: string,
  tools: readonly string[],
  templateVars: TemplateVars,
): WriteReport['agents'] {
  const selection = resolveTools({ rosterTools: [], flagTools: [...tools] });
  const result = syncAgentFiles({ root, tools: selection.tools, templateVars });
  return {
    created: result.created,
    updated: result.updated,
    unchanged: result.unchanged,
    skipped: result.conflicts,
  };
}
