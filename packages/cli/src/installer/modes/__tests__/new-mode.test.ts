import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeDetectEnv, makeTempRoot } from '../../__tests__/helpers.ts';
import { scriptedPort } from '../../__tests__/scripted-port.ts';
import { runInstaller } from '../../steps/index.ts';
import { makeIo } from './fakes.ts';

async function installNew(extra: Record<string, unknown>, root = makeTempRoot()) {
  const { io, tickets, backlog } = makeIo(scriptedPort());
  const state = await runInstaller({
    detectEnv: makeDetectEnv({ root }),
    flags: { yes: true, mode: 'new', name: 'demo', prefix: 'DM', tools: ['claude'], ...extra },
    io,
    nodeRange: '>=22',
  } as Parameters<typeof runInstaller>[0]);
  return { root, state, tickets, backlog };
}

describe('AC1: New mode, scripted', () => {
  it('AC1: writes draft docs, the goal, the phases and the first ticket', async () => {
    const { root, tickets, backlog } = await installNew({
      goal: 'Help small teams ship safely.',
      phases: 'Build,Ship',
    });
    for (const doc of ['docs/constitution.md', 'docs/sdd/01-vision-and-scope.md']) {
      expect(readFileSync(path.join(root, doc), 'utf8')).toMatch(/^---\nstatus: draft\n---\n/);
    }
    const vision = readFileSync(path.join(root, 'docs/sdd/01-vision-and-scope.md'), 'utf8');
    expect(vision).toContain('Help small teams ship safely.');
    const phases = (backlog.inits[0] as { phases: Array<{ name: string }> }).phases;
    expect(phases.map((phase) => phase.name)).toEqual(['Build', 'Ship']);
    expect(tickets.created).toHaveLength(1);
    const first = tickets.created[0]!.input;
    expect(first).toMatchObject({ role: 'orchestrator', type: 'docs', size: 'M' });
    expect(String(first.title)).toContain('Complete the constitution and SDD with the Owner');
    expect(String(first.spec)).toContain('loomwork-init-docs');
    expect(String(first.spec)).toContain('docs/constitution.md');
  });

  it('AC1: AGENTS.md is not marked as a draft document', async () => {
    const { root } = await installNew({ goal: 'x' });
    expect(readFileSync(path.join(root, 'AGENTS.md'), 'utf8')).not.toMatch(/^---\nstatus: draft/);
    expect(existsSync(path.join(root, 'docs/sdd/README.md'))).toBe(true);
  });

  it('AC1: an empty goal renders the placeholder line in English', async () => {
    const { root } = await installNew({ goal: '', language: 'en' });
    const vision = readFileSync(path.join(root, 'docs/sdd/01-vision-and-scope.md'), 'utf8');
    expect(vision).toContain('To be written with the Owner');
  });

  it('AC1: an empty goal renders the placeholder line in Spanish', async () => {
    const { root } = await installNew({ goal: '', language: 'es' });
    const vision = readFileSync(path.join(root, 'docs/sdd/01-vision-and-scope.md'), 'utf8');
    expect(vision).toContain('Por redactar con el Owner');
  });

  it('AC1: "decide later" keeps the default phase', async () => {
    const { backlog } = await installNew({ goal: 'x' });
    expect((backlog.inits[0] as { phases?: unknown }).phases).toBeUndefined();
  });
});
