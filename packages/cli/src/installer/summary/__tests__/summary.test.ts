import { describe, expect, it } from 'vitest';
import { fakeBacklog, makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { formatSummary } from '../index.ts';

describe('AC1: summary', () => {
  it('AC1: names what was created and, for chosen tools that are not installed, how to install them', async () => {
    const root = makeTempRoot();
    const lines: string[] = [];
    const state = await runInstaller({
      detectEnv: makeDetectEnv({ root, bins: { claude: '/bin/claude' } }),
      flags: { yes: true, name: 'demo', tools: ['claude', 'cursor'] },
      io: { prompts: scriptedPort(), out: (line) => lines.push(line), backlog: fakeBacklog() },
      nodeRange: '>=22',
    });
    const text = formatSummary(state.summary!);
    expect(text).toContain('AGENTS.md');
    expect(text).toContain('docs/constitution.md');
    expect(text).toContain('.cursor/');
    expect(state.summary?.missingTools).toEqual([
      expect.objectContaining({ tool: 'cursor', hint: expect.stringContaining('cursor') }),
    ]);
    expect(text).toMatch(/install.*cursor|cursor.*install/is);
    expect(text).toMatch(/orchestrator/i);
    expect(lines.join('\n')).toContain('docs/constitution.md');
  });
});
