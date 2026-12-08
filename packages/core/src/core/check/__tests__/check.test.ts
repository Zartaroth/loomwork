import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { SerializableTicket } from '../../domain/codec.ts';
import { serializeBacklogConfig, serializeTicket } from '../../domain/codec.ts';
import type { TicketFrontmatter } from '../../domain/types.ts';
import { runBacklogCheck } from '../check.ts';
import { buildBacklogConfig } from '../init-config.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';

const DEFAULT_BACKLOG_CONFIG = buildBacklogConfig(FIVOLD_INIT_OPTIONS);

const tempDirs: string[] = [];

async function makeBacklogDir(
  tickets: SerializableTicket[],
  nextId = tickets.length + 1,
): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-check-'));
  tempDirs.push(dir);
  await fs.mkdir(path.join(dir, 'tickets'), { recursive: true });
  await fs.writeFile(
    path.join(dir, 'loomwork.yaml'),
    serializeBacklogConfig(DEFAULT_BACKLOG_CONFIG),
    'utf8',
  );
  await fs.writeFile(path.join(dir, 'next-id'), `${nextId}\n`, 'utf8');
  for (const ticket of tickets) {
    await fs.writeFile(
      path.join(dir, 'tickets', `${ticket.frontmatter.id}.md`),
      serializeTicket(ticket),
      'utf8',
    );
  }
  return dir;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function baseTicket(
  id: `FIV-${string}`,
  overrides: Partial<TicketFrontmatter> = {},
): SerializableTicket {
  return {
    frontmatter: {
      id,
      title: `Ticket ${id}`,
      type: 'feature',
      phase: 1,
      area: ['api'],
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
      created: { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator' },
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
      ],
      ...overrides,
    },
    body: '## Objetivo\n\nSpec de prueba.\n',
  };
}

describe('Validador `check` sobre integridad e historial manipulado', () => {
  it('passes a clean backlog with done dependencies and a valid history', async () => {
    const t1 = baseTicket('FIV-0001', {
      status: 'done',
      pr: 1,
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        {
          at: '2026-12-03T10:01:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'backlog',
          to: 'ready',
        },
        {
          at: '2026-12-03T10:02:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'ready',
          to: 'planning',
        },
        {
          at: '2026-12-03T10:02:30.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'planning',
          to: 'in-progress',
        },
        {
          at: '2026-12-03T10:03:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'in-progress',
          to: 'in-review',
          pr: 1,
        },
        {
          at: '2026-12-03T10:04:00.000Z',
          by: 'system',
          action: 'move',
          from: 'in-review',
          to: 'done',
        },
      ],
    });
    const t2 = baseTicket('FIV-0002', {
      status: 'ready',
      deps: ['FIV-0001'],
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        {
          at: '2026-12-03T10:05:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'backlog',
          to: 'ready',
        },
      ],
    });

    const dir = await makeBacklogDir([t1, t2], 3);
    const result = await runBacklogCheck(dir);
    expect(result.ok).toBe(true);
    expect(result.issues).toEqual([]);
  });

  it('detects dependency cycles, missing dependencies and ready with an unfinished dependency', async () => {
    const t1 = baseTicket('FIV-0001', { status: 'ready', deps: ['FIV-0002'] });
    const t2 = baseTicket('FIV-0002', { status: 'backlog', deps: ['FIV-0001', 'FIV-9999'] });
    const dir = await makeBacklogDir([t1, t2], 3);

    const result = await runBacklogCheck(dir);
    expect(result.ok).toBe(false);
    const codes = result.issues.map((i) => i.code);
    expect(codes).toContain('DEPENDENCY_CYCLE');
    expect(codes).toContain('MISSING_DEPENDENCY');
    expect(codes).toContain('UNMET_READY_DEPENDENCY');
  });

  it('detects a history tampered with by a role without permission (worker moving to done or editing)', async () => {
    const tampered = baseTicket('FIV-0001', {
      status: 'done',
      pr: 1,
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        { at: '2026-12-03T10:01:00.000Z', by: 'worker:builder', action: 'edit' },
        {
          at: '2026-12-03T10:02:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'backlog',
          to: 'ready',
        },
        {
          at: '2026-12-03T10:03:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'ready',
          to: 'planning',
        },
        {
          at: '2026-12-03T10:03:30.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'planning',
          to: 'in-progress',
        },
        {
          at: '2026-12-03T10:04:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'in-progress',
          to: 'in-review',
          pr: 1,
        },
        {
          at: '2026-12-03T10:05:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'in-review',
          to: 'done',
        },
      ],
    });
    const dir = await makeBacklogDir([tampered], 2);

    const result = await runBacklogCheck(dir);
    expect(result.ok).toBe(false);
    expect(result.issues.filter((i) => i.code === 'INVALID_HISTORY').length).toBeGreaterThanOrEqual(
      2,
    );
  });

  it('detects a discontinuity in the history, invalid jumps and an inconsistent final status', async () => {
    const broken = baseTicket('FIV-0001', {
      status: 'in-progress',
      history: [
        { at: '2026-12-03T10:00:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        {
          at: '2026-12-03T10:01:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'backlog',
          to: 'in-review',
        },
      ],
    });
    const dir = await makeBacklogDir([broken], 2);

    const result = await runBacklogCheck(dir);
    expect(result.ok).toBe(false);
    expect(result.issues.some((i) => i.code === 'INVALID_HISTORY')).toBe(true);
  });
});
