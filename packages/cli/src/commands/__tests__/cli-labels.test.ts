import { describe, expect, it } from 'vitest';
import type {
  ActorContext,
  BacklogConfig,
  BacklogService,
  CheckResult,
  MigrateSummary,
  MutationResult,
  TicketFrontmatter,
} from '@loomwork/core';
import type { SyncResult } from '@loomwork/github';
import {
  formatCheck,
  formatMigrateSummary,
  formatSyncResult,
  formatWhoami,
} from '../../format/index.ts';
import { runCli } from '../../main.ts';

function makeMutationResult(status: TicketFrontmatter['status']): MutationResult {
  return {
    ticket: {
      frontmatter: {
        id: 'LW-0001',
        title: 'Sample ticket',
        type: 'chore',
        phase: 1,
        area: ['cli'],
        role: 'builder',
        size: 'M',
        priority: 'media',
        status,
        deps: [],
        parent: null,
        assignee: null,
        branch: null,
        pr: null,
        github: null,
        created: { at: '2026-12-08T00:00:00.000Z', by: 'orchestrator' },
        history: [],
      },
      body: '',
      sections: { spec: '', plan: '', log: '', report: '' },
    },
    commitSha: 'abcdef1234567890',
    pushStarted: false,
    retriedPendingPush: false,
  };
}

function makeFakeService(): BacklogService {
  const config = {
    project: { name: 'loomwork', ticketPrefix: 'LW', language: 'en' },
    fields: { areas: ['cli', 'core'] },
  } as unknown as BacklogConfig;

  const stub = (status: TicketFrontmatter['status']) => async () => makeMutationResult(status);

  return {
    getConfig: async () => config,
    edit: stub('backlog'),
    start: stub('planning'),
    planSubmit: stub('in-progress'),
    planApprove: stub('in-progress'),
    planReject: stub('planning'),
    unblock: stub('in-progress'),
    requestChanges: stub('in-progress'),
    plan: stub('planning'),
    report: stub('in-progress'),
    red: stub('in-progress'),
    unlockTest: stub('in-progress'),
  } as unknown as BacklogService;
}

async function runWithStdout(argv: string[], service: BacklogService): Promise<string> {
  const chunks: string[] = [];
  const origWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
    return true;
  }) as typeof process.stdout.write;
  try {
    await runCli(['node', 'loomwork', ...argv], {
      serviceFactory: () => service,
      onAfterWrite: () => {},
    });
    return chunks.join('');
  } finally {
    process.stdout.write = origWrite;
  }
}

describe('LW-0035 AC1: CLI English confirmation and formatter labels', () => {
  it('emits English confirmation labels for ticket mutations and TDD commands', async () => {
    const service = makeFakeService();

    const cases: Array<{ argv: string[]; expected: string }> = [
      { argv: ['edit', 'LW-0001', '--title', 'Updated'], expected: 'LW-0001: ticket updated' },
      { argv: ['start', 'LW-0001'], expected: 'LW-0001: started (planning)' },
      { argv: ['plan-submit', 'LW-0001'], expected: 'LW-0001: plan submitted' },
      { argv: ['plan-approve', 'LW-0001'], expected: 'LW-0001: plan approved' },
      {
        argv: ['plan-reject', 'LW-0001', '--reason', 'Missing AC'],
        expected: 'LW-0001: plan rejected',
      },
      { argv: ['unblock', 'LW-0001'], expected: 'LW-0001: unblocked' },
      {
        argv: ['request-changes', 'LW-0001', '--reason', 'Fix lint'],
        expected: 'LW-0001: changes requested',
      },
      { argv: ['plan', 'LW-0001', '--file', 'package.json'], expected: 'LW-0001: plan updated' },
      {
        argv: ['report', 'LW-0001', '--file', 'package.json'],
        expected: 'LW-0001: report updated',
      },
      { argv: ['red', 'LW-0001'], expected: 'LW-0001: red commit recorded' },
      {
        argv: ['unlock-test', 'LW-0001', '--file', 'a.test.ts', '--reason', 'Clarified'],
        expected: 'LW-0001: test unlocked (a.test.ts)',
      },
    ];

    for (const testCase of cases) {
      const output = await runWithStdout(testCase.argv, service);
      expect(output).toContain(testCase.expected);
    }
  });

  it('formats whoami, check, migrate and sync summaries in English', () => {
    const actor: ActorContext = {
      role: 'owner',
      tier: null,
      actor: 'owner',
      ownedTicketId: null,
      rule: 'main-checkout',
      worktree: null,
      sessionId: null,
      dispatchId: null,
      terminalHandle: null,
      orcaAgent: null,
      reason: 'Main checkout',
    };
    expect(formatWhoami(actor)).toContain('Rule: main-checkout');

    const checkResult: CheckResult = {
      ok: true,
      ticketCount: 2,
      epicCount: 1,
      issues: [],
      warnings: [
        { code: 'UNKNOWN_HISTORY_ACTION', message: 'Example warning', ticketId: 'LW-0001' },
      ],
    };
    expect(formatCheck(checkResult)).toContain('Warnings (1):');

    const migrateSummary: MigrateSummary = {
      backlogDir: '/tmp/repo/.loomwork',
      dryRun: false,
      changed: true,
      results: [
        {
          id: '0001',
          description: 'Example migration',
          applied: true,
          plan: ['Step 1'],
          pushedRemote: false,
          pushSkippedReason: 'disabled',
          diff: '',
          commitSha: null,
          deletedLegacyRemote: false,
        },
      ],
    };
    expect(formatMigrateSummary(migrateSummary)).toContain('Remote push skipped (disabled).');

    const syncResult = {
      dryRun: false,
      coalesced: false,
      owner: 'Zartaroth',
      repo: 'loomwork',
      projectInitialized: true,
      projectId: 'PVT_1',
      projectNumber: 1,
      extraPasses: 2,
      transitionedToDone: [],
      createdIssues: [],
      updatedIssues: [],
      closedIssues: [],
      reopenedIssues: [],
      addedProjectItems: [],
      updatedProjectItems: [],
      savedTicketRefs: [],
      unchangedCount: 0,
      skippedProposals: [],
      warnings: ['Warning one'],
      actions: [{ ticketId: 'LW-0001', kind: 'update', summary: 'Updated issue' }],
    } as unknown as SyncResult;
    const syncText = formatSyncResult(syncResult);
    expect(syncText).toContain('(extra passes: 2)');
    expect(syncText).toContain('Warnings:');
    expect(syncText).toContain('Actions:');
  });
});
