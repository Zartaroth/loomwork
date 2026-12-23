import { describe, expect, it } from 'vitest';
import {
  buildBacklogConfig,
  buildBoardSummary,
  type Ticket,
  type VerifyContractResult,
} from '@loomwork/core';
import { formatBoard, formatVerifyResult } from '../index.ts';

function makeDummyTicket(id: 'DM-0001'): Ticket {
  return {
    frontmatter: {
      id,
      title: 'Demo',
      type: 'chore',
      phase: 1,
      area: ['core'],
      role: 'builder',
      size: 'S',
      priority: 'media',
      status: 'in-progress',
      deps: [],
      parent: null,
      assignee: null,
      branch: null,
      pr: null,
      github: null,
      created: { at: '2026-12-08T00:00:00.000Z', by: 'orchestrator' },
      history: [],
    },
    sections: { spec: '', plan: '', log: '', report: '' },
    body: '',
  };
}

describe('formatBoard column labels', () => {
  it('renders Spanish and English column labels from config', () => {
    const esConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'es' });
    const esRendered = formatBoard(buildBoardSummary([], undefined, esConfig));
    for (const status of esConfig.statuses) {
      expect(esRendered).toContain(status.column);
    }

    const enConfig = buildBacklogConfig({ name: 'demo', prefix: 'DM', language: 'en' });
    const enRendered = formatBoard(buildBoardSummary([], undefined, enConfig));
    for (const status of enConfig.statuses) {
      expect(enRendered).toContain(status.column);
    }
  });
});

describe('formatVerifyResult', () => {
  it('formats verify output without a red commit (passing and failing)', () => {
    const passRes: VerifyContractResult = {
      ticket: makeDummyTicket('DM-0001'),
      commitSha: '1234567890abcdef',
      pushStarted: false,
      retriedPendingPush: false,
      ok: true,
      contractOk: true,
      policy: 'none',
      redCommit: null,
      resolvedRedCommit: null,
      rebased: false,
      files: [],
      evidence: [
        {
          kind: 'check',
          command: 'pnpm lint',
          ok: true,
          exitCode: 0,
          durationMs: 120,
          logPath: '.loomwork/runs/DM-0001/1.log',
        },
      ],
    };

    const renderedPass = formatVerifyResult(passRes);
    expect(renderedPass).toContain(
      'DM-0001: verify OK (no red commit, policy none) [commit 1234567]',
    );
    expect(renderedPass).toContain('✓ pnpm lint: pass (120ms) · .loomwork/runs/DM-0001/1.log');

    const failRes: VerifyContractResult = {
      ...passRes,
      ok: false,
      evidence: [{ ...passRes.evidence[0]!, ok: false, exitCode: 1 }],
    };
    const renderedFail = formatVerifyResult(failRes);
    expect(renderedFail).toContain('DM-0001: verify FAILED (no red commit, policy none)');
    expect(renderedFail).toContain('✗ pnpm lint: fail');
  });

  it('formats verify output with a rebased red commit', () => {
    const res: VerifyContractResult = {
      ticket: makeDummyTicket('DM-0001'),
      commitSha: null,
      pushStarted: false,
      retriedPendingPush: false,
      ok: true,
      contractOk: true,
      policy: 'required',
      redCommit: 'aaaaaaa1111111',
      resolvedRedCommit: 'bbbbbbb2222222',
      rebased: true,
      files: [{ file: 'src/a.test.ts', status: 'ok', findings: [] }],
      evidence: [],
    };

    const rendered = formatVerifyResult(res);
    expect(rendered).toContain(
      'DM-0001: verify OK (red bbbbbbb ← rebased from aaaaaaa via patch-id)',
    );
    expect(rendered).toContain('✓ src/a.test.ts: ok');
  });
});
