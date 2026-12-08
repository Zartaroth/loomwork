import { describe, expect, it } from 'vitest';
import {
  parseTicket,
  parseTicketSections,
  serializeTicket,
  serializeTicketSections,
} from '../../index.ts';
import { formatIssueBody } from '../../../github/mapping.ts';

function sampleFrontmatterYaml(extra = ''): string {
  return [
    '---',
    'id: LW-0010',
    'title: Ticket sections round-trip',
    'type: feature',
    'phase: 1',
    'area:',
    '  - core',
    'role: builder',
    'size: M',
    'priority: alta',
    'status: in-progress',
    'deps: []',
    'parent: null',
    'assignee:',
    '  dispatch: ctx_1',
    '  session: sess_1',
    'branch: feature/sections',
    'pr: null',
    'github: null',
    'created:',
    '  at: 2026-12-07T10:00:00.000Z',
    '  by: orchestrator',
    'history:',
    '  - at: 2026-12-07T10:00:00.000Z',
    '    by: orchestrator',
    '    action: create',
    '    to: backlog',
    ...(extra ? [extra] : []),
    '---',
  ].join('\n');
}

describe('AC1: ticket sections codec round-trip', () => {
  it('reads and writes a ticket with all four canonical sections losslessly and stably', () => {
    const raw = [
      sampleFrontmatterYaml(),
      '',
      '## Spec',
      '',
      '### Objective',
      '',
      'Preserve **all** content including fenced examples:',
      '',
      '```markdown',
      '## Plan',
      '- [ ] T1 Example inside code fence',
      '```',
      '',
      '### Done when',
      '',
      '- [ ] AC1 passes',
      '',
      '## Plan',
      '',
      'Intro note before tasks.',
      '',
      '- [x] T1 Write red tests',
      '',
      'Note between tasks.',
      '',
      '- [ ] T2 Implement domain parser',
      '',
      '## Log',
      '',
      '- 2026-12-07T10:05:00.000Z · orchestrator · Approved scope.',
      '- 2026-12-07T10:15:00.000Z · worker:builder · Started red commit.',
      '',
      '## Report',
      '',
      '| Check | Result |',
      '|---|---|',
      '| `pnpm test` | passed |',
      '',
    ].join('\n');

    const parsed = parseTicket(raw, 'LW-0010.md');
    expect(parsed.sections).toEqual({
      spec: [
        '### Objective',
        '',
        'Preserve **all** content including fenced examples:',
        '',
        '```markdown',
        '## Plan',
        '- [ ] T1 Example inside code fence',
        '```',
        '',
        '### Done when',
        '',
        '- [ ] AC1 passes',
      ].join('\n'),
      plan: [
        'Intro note before tasks.',
        '',
        '- [x] T1 Write red tests',
        '',
        'Note between tasks.',
        '',
        '- [ ] T2 Implement domain parser',
      ].join('\n'),
      log: [
        '- 2026-12-07T10:05:00.000Z · orchestrator · Approved scope.',
        '- 2026-12-07T10:15:00.000Z · worker:builder · Started red commit.',
      ].join('\n'),
      report: ['| Check | Result |', '|---|---|', '| `pnpm test` | passed |'].join('\n'),
    });

    const firstWritten = serializeTicket(parsed);
    expect(firstWritten).toBe(raw);
    const reparsed = parseTicket(firstWritten, 'LW-0010.md');
    const secondWritten = serializeTicket(reparsed);
    expect(reparsed).toEqual(parsed);
    expect(secondWritten).toBe(firstWritten);
  });

  it('maps legacy free bodies to Spec losslessly and stabilizes on subsequent round-trips', () => {
    const legacyRaw = [
      sampleFrontmatterYaml(),
      '',
      '## Objective',
      '',
      'Legacy body without canonical headings.',
      '',
      '## Changes',
      '',
      '- Item 1',
      '- [ ] Checkbox in spec',
      '',
    ].join('\n');

    const parsed = parseTicket(legacyRaw, 'LW-0010.md');
    expect(parsed.sections.spec).toBe(
      [
        '## Objective',
        '',
        'Legacy body without canonical headings.',
        '',
        '## Changes',
        '',
        '- Item 1',
        '- [ ] Checkbox in spec',
      ].join('\n'),
    );
    expect(parsed.sections.plan).toBe('');
    expect(parsed.sections.log).toBe('');
    expect(parsed.sections.report).toBe('');

    const written = serializeTicket(parsed);
    expect(written).toContain('\n## Spec\n\n## Objective\n');
    expect(written).toContain('\n## Plan\n\n## Log\n\n## Report\n');

    const reparsed = parseTicket(written, 'LW-0010.md');
    expect(reparsed).toEqual(parsed);
    expect(serializeTicket(reparsed)).toBe(written);
  });

  it('assigns unknown text before the first heading to Spec losslessly and stably', () => {
    const withPreambleBeforeSpec = [
      sampleFrontmatterYaml(),
      '',
      'Preamble text before Spec heading.',
      '',
      '## Spec',
      '',
      'Main spec body.',
      '',
      '## Plan',
      '',
      '- [ ] T1 First task',
      '',
      '## Log',
      '',
      '## Report',
      '',
    ].join('\n');

    const parsedA = parseTicket(withPreambleBeforeSpec, 'LW-0010.md');
    expect(parsedA.sections.spec).toBe('Preamble text before Spec heading.\n\nMain spec body.');
    expect(parsedA.sections.plan).toBe('- [ ] T1 First task');
    const writtenA = serializeTicket(parsedA);
    expect(parseTicket(writtenA)).toEqual(parsedA);
    expect(serializeTicket(parseTicket(writtenA))).toBe(writtenA);

    const withPreambleBeforePlan = [
      sampleFrontmatterYaml(),
      '',
      'Loose spec text before Plan.',
      '',
      '## Plan',
      '',
      '- [ ] T1 Only task',
      '',
    ].join('\n');

    const parsedB = parseTicket(withPreambleBeforePlan, 'LW-0010.md');
    expect(parsedB.sections.spec).toBe('Loose spec text before Plan.');
    expect(parsedB.sections.plan).toBe('- [ ] T1 Only task');
    expect(parsedB.sections.log).toBe('');
    expect(parsedB.sections.report).toBe('');
    const writtenB = serializeTicket(parsedB);
    expect(parseTicket(writtenB)).toEqual(parsedB);
    expect(serializeTicket(parseTicket(writtenB))).toBe(writtenB);
  });

  it('parses and serializes sections directly and mirrors only Spec + Plan progress to GitHub', () => {
    const sections = parseTicketSections(
      [
        '## Spec',
        '',
        'Public ticket specification.',
        '',
        '## Plan',
        '',
        '- [x] T1 Done one',
        '- [x] T2 Done two',
        '- [x] T3 Done three',
        '- [ ] T4 Pending four',
        '- [ ] T5 Pending five',
        '',
        '## Log',
        '',
        '- 2026-12-07T10:00:00.000Z · worker:builder · Private repo log note',
        '',
        '## Report',
        '',
        'Private repo report.',
      ].join('\n'),
    );
    const body = serializeTicketSections(sections);
    const ticket = parseTicket(`${sampleFrontmatterYaml()}\n\n${body}`, 'LW-0010.md');
    const issueBody = formatIssueBody(ticket, 'Zartaroth', 'loomwork');

    expect(issueBody).toContain('Public ticket specification.');
    expect(issueBody).toContain('Plan: 3/5 tasks');
    expect(issueBody).not.toContain('Private repo log note');
    expect(issueBody).not.toContain('Private repo report.');
    expect(issueBody).not.toContain('T4 Pending four');
  });
});
