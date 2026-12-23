import { AGENT_TOOLS, resolveTools } from '@loomwork/agents';
import type { Step } from './state.ts';

/** Step 4: detected tools are preselected; any tool can be chosen, installed or not. */
export const toolsStep: Step = async (state, io) => {
  const detected = new Set<string>((state.detection?.tools ?? []).map((tool) => tool.tool));
  let initial: string[] = [...detected];
  if (state.flags.tools !== undefined) {
    const requested = resolveTools({ rosterTools: [], flagTools: [...state.flags.tools] });
    for (const unknown of requested.unknown) {
      io.out(`! unknown tool "${unknown}": skipped`);
    }
    initial = [...requested.tools];
  }
  const chosen = await io.prompts.multiselect({
    id: 'tools',
    message: 'Which AI tools do you use?',
    initial,
    options: AGENT_TOOLS.map((tool) => ({
      value: tool as string,
      label: tool,
      hint: detected.has(tool) ? 'detected' : 'not detected',
    })),
  });
  return { ...state, tools: resolveTools({ rosterTools: [], flagTools: chosen }).tools };
};
