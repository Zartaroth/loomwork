import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  evaluateDefinitionOfReady,
  getAllowedTransitions,
  type TicketFrontmatter,
} from '../../../vendor/backlog-core.mjs';
import { OWNER_ACTOR } from '../identity.ts';
import { applyDorToTransitions } from '../snapshot.ts';

const CONFIG = buildBacklogConfig({ name: 'loomwork', prefix: 'LW', areas: ['core'] });

function makeBacklogTicket(): TicketFrontmatter {
  return {
    id: 'LW-0001',
    title: 'Sample ticket',
    type: 'feature',
    phase: 0,
    area: ['core'],
    role: 'builder',
    size: 'M',
    priority: 'media',
    status: 'backlog',
    deps: [],
    parent: null,
    assignee: null,
    branch: null,
    pr: null,
    github: null,
    created: { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator' },
    history: [
      { at: '2026-12-07T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
    ],
  };
}

describe('applyDorToTransitions', () => {
  it('disables transition to ready with Definition of Ready reason when DoR fails', () => {
    const fm = makeBacklogTicket();
    const byId = new Map([[fm.id, fm]]);
    const base = getAllowedTransitions(fm, OWNER_ACTOR, byId);
    const dor = evaluateDefinitionOfReady(fm, '### Objective\nIncomplete', CONFIG, byId);
    expect(dor.ready).toBe(false);

    const updated = applyDorToTransitions(base, dor);
    const toReady = updated.find((t) => t.to === 'ready');
    expect(toReady?.allowed).toBe(false);
    expect(toReady?.reason).toMatch(/^Definition of Ready:/);

    const otherBase = base.filter((t) => t.to !== 'ready');
    const otherUpdated = updated.filter((t) => t.to !== 'ready');
    expect(otherUpdated).toEqual(otherBase);
  });

  it('leaves transitions unchanged when DoR is ready', () => {
    const fm = makeBacklogTicket();
    const byId = new Map([[fm.id, fm]]);
    const base = getAllowedTransitions(fm, OWNER_ACTOR, byId);
    const validSpec = [
      '### Objective',
      'Complete objective.',
      '',
      '### Context',
      'Some context.',
      '',
      '### Scope',
      'In scope.',
      '',
      '### Done when',
      '- [ ] AC1 — Works.',
    ].join('\n');
    const dor = evaluateDefinitionOfReady(fm, validSpec, CONFIG, byId);
    expect(dor.ready).toBe(true);

    const updated = applyDorToTransitions(base, dor);
    expect(updated).toEqual(base);
  });
});
