import { resolveTools, AGENT_TOOLS } from '@loomwork/agents';
import { KNOWN_ROSTER_TOOLS } from '@loomwork/core';
import { describe, expect, it } from 'vitest';

describe('AC2: the tools `config set` accepts are the tools `agents sync` generates', () => {
  it('AC2: every known roster tool is accepted by agents, and manual has no target', () => {
    for (const tool of KNOWN_ROSTER_TOOLS) {
      expect(resolveTools({ rosterTools: [tool] }).unknown, tool).toEqual([]);
    }
    expect(resolveTools({ rosterTools: ['manual'] }).tools).toEqual([]);
  });

  it('AC2: every target agents can generate is a known roster tool', () => {
    for (const target of AGENT_TOOLS) {
      expect(KNOWN_ROSTER_TOOLS).toContain(target);
    }
  });
});
