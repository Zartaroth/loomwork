import { describe, expect, it } from 'vitest';
import { buildBacklogConfig } from '../../core/init-config.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';

import {
  parseBacklogConfig,
  parseTicket,
  serializeBacklogConfig,
  serializeTicket,
  serializeTicketSections,
} from '../codec.ts';
import { BacklogError } from '../errors.ts';
import { BacklogConfigSchema, TicketFrontmatterSchema } from '../schema.ts';
import type { Ticket } from '../types.ts';

const DEFAULT_BACKLOG_CONFIG = buildBacklogConfig(FIVOLD_INIT_OPTIONS);

function makeValidTicket(): Ticket {
  const sections = {
    spec: '## Objetivo\n\nConstruir el módulo de clientes.',
    plan: '- [ ] T1 Crear endpoints',
    log: '- 2026-12-03T22:20:00.000Z · worker:builder · Migración preparada.',
    report: 'Pendiente.',
  };
  return {
    frontmatter: {
      id: 'FIV-0007',
      title: 'API de customers y retirada de notes',
      type: 'feature',
      phase: 1,
      area: ['api', 'docs'],
      role: 'builder',
      size: 'L',
      priority: 'alta',
      status: 'in-progress',
      deps: ['FIV-0005'],
      parent: null,
      assignee: { dispatch: 'ctx_123', session: 'sess_456' },
      branch: 'feature/api-customers',
      pr: 26,
      github: { issue: 31, item: 'PVTI_789' },
      created: { at: '2026-12-03T22:10:00.000Z', by: 'orchestrator' },
      history: [
        { at: '2026-12-03T22:10:00.000Z', by: 'orchestrator', action: 'create', to: 'backlog' },
        {
          at: '2026-12-03T22:12:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'backlog',
          to: 'ready',
        },
        {
          at: '2026-12-03T22:15:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'ready',
          to: 'planning',
        },
        {
          at: '2026-12-03T22:16:00.000Z',
          by: 'worker:builder',
          action: 'move',
          from: 'planning',
          to: 'plan-review',
        },
        {
          at: '2026-12-03T22:18:00.000Z',
          by: 'orchestrator',
          action: 'move',
          from: 'plan-review',
          to: 'in-progress',
        },
      ],
    },
    sections,
    body: serializeTicketSections(sections),
  };
}

describe('Zod schema of tickets and backlog.yaml', () => {
  it('validates a full frontmatter conforming to §2.2', () => {
    const ticket = makeValidTicket();
    const res = TicketFrontmatterSchema.safeParse(ticket.frontmatter);
    expect(res.success).toBe(true);
  });

  it('rejects ids without the <PREFIX>-NNNN format, negative phases and the type "falta"', () => {
    const base = makeValidTicket().frontmatter;
    expect(TicketFrontmatterSchema.safeParse({ ...base, id: 'FIV-7' }).success).toBe(false);
    // Whether the phase exists in the backlog is checked by `check` against its configuration, not by the schema.
    expect(TicketFrontmatterSchema.safeParse({ ...base, phase: 6 }).success).toBe(true);
    expect(TicketFrontmatterSchema.safeParse({ ...base, phase: -1 }).success).toBe(false);
    expect(TicketFrontmatterSchema.safeParse({ ...base, type: 'falta' }).success).toBe(false);
    expect(TicketFrontmatterSchema.safeParse({ ...base, history: [] }).success).toBe(false);
  });

  it('validates the default backlog.yaml configuration', () => {
    expect(BacklogConfigSchema.safeParse(DEFAULT_BACKLOG_CONFIG).success).toBe(true);
    const serialized = serializeBacklogConfig(DEFAULT_BACKLOG_CONFIG);
    const reparsed = parseBacklogConfig(serialized);
    expect(reparsed).toEqual(DEFAULT_BACKLOG_CONFIG);
  });
});

describe('Codec estable YAML + Markdown', () => {
  it('serializes deterministically, with identical output after parsing and re-serializing', () => {
    const ticket = makeValidTicket();
    const first = serializeTicket(ticket);
    const parsed = parseTicket(first);
    const second = serializeTicket(parsed);
    expect(second).toBe(first);
    expect(parsed).toEqual(ticket);
  });

  it('keeps a fixed key order regardless of the input order in YAML', () => {
    const scrambled = `---
comments: []
status: backlog
title: Ticket desordenado
id: FIV-0001
created:
  by: orchestrator
  at: 2026-12-03T22:10:00.000Z
history:
  - to: backlog
    action: create
    by: orchestrator
    at: 2026-12-03T22:10:00.000Z
priority: media
size: M
role: builder
area: [tools]
phase: 0
type: chore
deps: []
parent: null
assignee: null
branch: null
pr: null
github: null
---
Cuerpo con CRLF\r\n\r\n`;

    const parsed = parseTicket(scrambled, 'FIV-0001.md');
    const serialized = serializeTicket(parsed);
    const keyOrder = serialized
      .split('\n')
      .filter((line) => /^[a-z]+:/.test(line))
      .map((line) => line.split(':')[0]);

    expect(keyOrder).toEqual([
      'id',
      'title',
      'type',
      'phase',
      'area',
      'role',
      'size',
      'priority',
      'status',
      'deps',
      'parent',
      'assignee',
      'branch',
      'pr',
      'github',
      'created',
      'history',
    ]);
    expect(serialized).not.toContain('\r\n');
  });

  it('throws BacklogError if the YAML frontmatter is missing', () => {
    expect(() => parseTicket('# Solo markdown', 'FIV-0002.md')).toThrowError(BacklogError);
  });
});
