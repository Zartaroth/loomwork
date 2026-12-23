import { ROSTER_ROLES, proposeRoster } from '../roster/index.ts';
import type { RosterConfig } from '@loomwork/core';
import type { Step } from './state.ts';

/** Step 6: proposal from the defaults table; the Owner can edit each role. */
export const rosterStep: Step = async (state, io) => {
  const proposal = proposeRoster({ tools: state.tools });
  io.out('Proposed roster:');
  for (const role of ROSTER_ROLES) {
    const entry = proposal[role];
    io.out(`  ${role}: ${entry?.tool}${entry?.model === undefined ? '' : ` (${entry.model})`}`);
  }
  const accepted = await io.prompts.confirm({
    id: 'roster.accept',
    message: 'Use this roster?',
    initial: true,
  });
  if (accepted) {
    return { ...state, roster: proposal };
  }
  const edits: RosterConfig = {};
  for (const role of ROSTER_ROLES) {
    const current = proposal[role];
    const tool = (
      await io.prompts.text({
        id: `roster.${role}.tool`,
        message: `Tool for ${role}`,
        initial: current?.tool,
      })
    ).trim();
    const model = (
      await io.prompts.text({
        id: `roster.${role}.model`,
        message: `Model for ${role} (empty: the tool's default)`,
        initial: current?.tool === tool ? (current.model ?? '') : '',
      })
    ).trim();
    edits[role] = model === '' ? { tool } : { tool, model };
  }
  return { ...state, roster: proposeRoster({ tools: state.tools, edits }) };
};
