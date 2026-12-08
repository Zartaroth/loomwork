import { describe, expect, it } from 'vitest';
import { buildBacklogConfig, buildBoardSummary, parseTicket } from '@loomwork/core';
import { formatBoard, formatTicketDetail } from '../formatters.ts';

const TICKET = `---
id: DM-0001
title: Sample ticket
type: feature
phase: null
area:
  - core
role: builder
size: M
priority: media
status: backlog
deps: []
parent: null
assignee: null
branch: null
pr: null
github: null
created:
  at: 2026-01-01T00:00:00.000Z
  by: owner
history:
  - at: 2026-01-01T00:00:00.000Z
    by: owner
    action: create
    to: backlog
---

## Spec

Body.
`;

describe('field labels by project language', () => {
  it('renders the show detail with English labels for en', () => {
    const ticket = parseTicket(TICKET, 'DM-0001.md');
    const out = formatTicketDetail(ticket, null, null, 'en');
    expect(out).toContain('Status: backlog');
    expect(out).toContain('Assignee: unassigned');
  });

  it('renders the show detail with Spanish labels for es', () => {
    const ticket = parseTicket(TICKET, 'DM-0001.md');
    const out = formatTicketDetail(ticket, null, null, 'es');
    expect(out).toContain('Estado: backlog');
    expect(out).toContain('Asignado: sin asignar');
    expect(out).toContain('Historial:');
  });

  it('renders the board header and empty column in each language', () => {
    const esConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'es' });
    const es = formatBoard(buildBoardSummary([], undefined, esConfig), 'es');
    expect(es).toContain('Tablero completo');
    expect(es).toContain('(vacío)');

    const enConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'en' });
    const en = formatBoard(buildBoardSummary([], undefined, enConfig), 'en');
    expect(en).toContain('Full board');
    expect(en).toContain('(empty)');
  });
});
