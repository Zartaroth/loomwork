import { describe, expect, it } from 'vitest';
import { SKILL_NAMES } from '../testing/paths.ts';
import { GENERATED_MARKER, generateAgentFiles } from '../index.ts';

const VARS = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-23',
};
const BEGIN = '<!-- loomwork:agents:begin -->';
const END = '<!-- loomwork:agents:end -->';

function agentsMdOf(existing: string | null): string {
  const files = generateAgentFiles({ tools: ['codex'], agentsMd: existing, templateVars: VARS });
  const found = files.find((entry) => entry.path === 'AGENTS.md');
  if (found === undefined) {
    throw new Error('AGENTS.md was not generated');
  }
  return found.content;
}

describe('AC2: AGENTS.md block', () => {
  const before = '# Mine\r\n\r\nCustom   text with\ttabs.\n\n';
  const after = '\n\n## Tail\nNo trailing newline';

  it('AC2: fills the block with a header, a workflow summary and every skill', () => {
    const output = agentsMdOf(`${before}${BEGIN}\nstale\n${END}${after}`);
    const block = output.slice(output.indexOf(BEGIN), output.indexOf(END) + END.length);
    expect(block).toContain(GENERATED_MARKER);
    expect(block).toContain('loomwork agents sync');
    expect(block).not.toContain('stale');
    for (const skill of SKILL_NAMES) {
      expect(block).toContain(skill);
    }
  });

  it('AC2: text outside the markers is byte-identical', () => {
    const output = agentsMdOf(`${before}${BEGIN}\nstale\n${END}${after}`);
    expect(output.startsWith(`${before}${BEGIN}`)).toBe(true);
    expect(output.endsWith(`${END}${after}`)).toBe(true);
  });

  it('AC2: a file without markers gets the block appended at the end', () => {
    const original = '# Plain\n\nHand written.\n';
    const output = agentsMdOf(original);
    expect(output.startsWith(original)).toBe(true);
    expect(output.indexOf(BEGIN)).toBeGreaterThan(original.length - 1);
    expect(output.trimEnd().endsWith(END)).toBe(true);
  });

  it('AC2: no file uses the AGENTS.md template with the block filled', () => {
    const output = agentsMdOf(null);
    expect(output).toContain('Demo');
    expect(output).not.toContain('{{');
    expect(output).toContain('## Agent instructions');
    expect(output).toContain(GENERATED_MARKER);
    expect(output.indexOf(BEGIN)).toBeLessThan(output.indexOf(GENERATED_MARKER));
    expect(output.indexOf(GENERATED_MARKER)).toBeLessThan(output.indexOf(END));
  });

  it('AC2: running the generator twice changes nothing the second time', () => {
    for (const start of [null, '# Plain\n', `x\n${BEGIN}\n${END}\ny\n`]) {
      const first = agentsMdOf(start);
      expect(agentsMdOf(first)).toBe(first);
    }
  });
});
