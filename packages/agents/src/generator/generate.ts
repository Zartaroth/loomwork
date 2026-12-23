import { renderTemplate, type TemplateVars } from '@loomwork/templates';
import { applyAgentsMdBlock, AGENTS_MD_PATH } from './agents-md-block.ts';
import { targetFiles } from './targets/index.ts';
import type { AgentTool, GeneratedFile } from './types.ts';

export interface GenerateInput {
  readonly tools: readonly AgentTool[];
  /** Current content of `AGENTS.md`, or `null` when the project has none. */
  readonly agentsMd: string | null;
  /** Current `.aider.conf.yml`, merged into when the `aider` tool is selected. */
  readonly aiderConfig?: string | null;
  /** Variables for the `AGENTS.md` template, used only when `agentsMd` is `null`. */
  readonly templateVars?: Partial<TemplateVars>;
}

/**
 * Pure: returns the files every selected tool needs. Paths shared by several tools
 * (`AGENTS.md`, `.agents/skills`) appear once. No tools means no files.
 */
export function generateAgentFiles(input: GenerateInput): GeneratedFile[] {
  if (input.tools.length === 0) {
    return [];
  }
  const base =
    input.agentsMd ??
    renderTemplate('AGENTS.md', {
      language: input.templateVars?.language,
      vars: input.templateVars ?? {},
    });
  const agentsMd = applyAgentsMdBlock(base);
  const context = { agentsMd, aiderConfig: input.aiderConfig ?? null };
  const byPath = new Map<string, string>([[AGENTS_MD_PATH, agentsMd]]);
  for (const tool of input.tools) {
    for (const file of targetFiles(tool, context)) {
      const previous = byPath.get(file.path);
      if (previous !== undefined && previous !== file.content) {
        throw new Error(`Two tools generate different content for ${file.path}.`);
      }
      byPath.set(file.path, file.content);
    }
  }
  return [...byPath].map(([path, content]) => ({ path, content }));
}
