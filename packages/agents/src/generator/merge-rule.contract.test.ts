import { describe, expect, it } from 'vitest';
import { AGENT_TOOLS, generateAgentFiles, type GeneratedFile } from '../index.ts';

const VARS = {
  projectName: 'Demo',
  ticketPrefix: 'DM',
  language: 'en',
  packageManager: 'pnpm',
  date: '2026-12-30',
};

type Merge = 'owner' | 'orchestrator';

function everything(merge: Merge | undefined): GeneratedFile[] {
  return generateAgentFiles({
    tools: AGENT_TOOLS,
    agentsMd: null,
    aiderConfig: null,
    templateVars: VARS,
    merge,
  });
}

/** Sentences that say the Owner is the only one who merges. */
const OWNER_ONLY =
  /nobody else merges|only the owner merges|the owner merges|owner approves and merges|you never merge|never .{0,40}merge a (pr|pull request)/i;
/** Sentences that say the Orchestrator merges. */
const ORCHESTRATOR_MERGES = /the orchestrator merges|orchestrator may merge|orchestrator merges/i;

function offenders(files: GeneratedFile[], pattern: RegExp): string[] {
  return files.filter((file) => pattern.test(file.content)).map((file) => file.path);
}

function agentsBlock(files: GeneratedFile[]): string {
  const agentsMd = files.find((file) => file.path === 'AGENTS.md')?.content ?? '';
  return agentsMd.slice(
    agentsMd.indexOf('<!-- loomwork:agents:begin -->'),
    agentsMd.indexOf('<!-- loomwork:agents:end -->'),
  );
}

describe('AC4: who merges in the generated text', () => {
  it('AC4: with merge orchestrator no generated file says only the Owner merges', () => {
    const files = everything('orchestrator');
    expect(offenders(files, OWNER_ONLY)).toEqual([]);
    expect(agentsBlock(files)).toMatch(/orchestrator merges/i);
    expect(files.some((file) => file.path.includes('loomwork-orchestrator'))).toBe(true);
  });

  it('AC4: with merge owner (explicit or by default) nothing says the Orchestrator merges', () => {
    for (const files of [everything('owner'), everything(undefined)]) {
      expect(offenders(files, ORCHESTRATOR_MERGES)).toEqual([]);
      expect(agentsBlock(files)).toMatch(/owner merges/i);
    }
  });

  it('AC4: the default is the same text as an explicit owner', () => {
    expect(everything(undefined)).toEqual(everything('owner'));
  });

  it('AC4: no variant marker is left in any generated file', () => {
    for (const merge of ['owner', 'orchestrator'] as const) {
      expect(offenders(everything(merge), /<!-- \/?merge/)).toEqual([]);
    }
  });

  it('AC4: a worker is never told to merge, whoever merges', () => {
    for (const merge of ['owner', 'orchestrator'] as const) {
      const worker = everything(merge).find((file) =>
        file.path.endsWith('loomwork-worker/SKILL.md'),
      );
      expect(worker?.content).toMatch(/do not merge/i);
    }
  });
});
