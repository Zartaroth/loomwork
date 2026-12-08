import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { READY_SPEC } from '../../../../core/src/test-support/ready-spec.ts';
import { runCli } from '../../main.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

const ORCH: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

function makeFileMutants(file: string, count: number) {
  return {
    language: 'typescript',
    source: 'export const x = 1;',
    mutants: Array.from({ length: count }, (_, idx) => ({
      id: `${file}-${idx + 1}`,
      mutatorName: 'ArithmeticOperator',
      replacement: '-',
      location: { start: { line: idx + 1, column: 1 }, end: { line: idx + 1, column: 5 } },
      status: 'Survived',
    })),
  };
}

describe('mutation-import integration (AC3)', () => {
  it('AC3: mutation-import proposes tickets respecting max/min-survivors and is idempotent', async () => {
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-mutation-import-'));
    tempRoots.push(repoDir);
    await git(repoDir, ['init', '-b', 'develop']);
    await git(repoDir, ['config', 'user.name', 'Test User']);
    await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
    await git(repoDir, ['add', 'README.md']);
    await git(repoDir, ['commit', '-m', 'chore: init']);

    const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
    await orch.init({ name: 'mut-test', prefix: 'LW', areas: ['core'] });
    const parent = (
      await orch.create({
        title: 'Periodic mutation run',
        type: 'chore',
        role: 'runner',
        spec: READY_SPEC,
      })
    ).ticket.frontmatter.id;

    const reportPath = path.join(repoDir, 'stryker-report.json');
    const report = {
      schemaVersion: '2',
      thresholds: { high: 80, low: 60 },
      files: {
        'src/domain/below-threshold.ts': makeFileMutants('below', 2),
        'src/domain/first.ts': makeFileMutants('first', 5),
        'src/domain/second.ts': makeFileMutants('second', 4),
        'src/domain/third.ts': makeFileMutants('third', 3),
      },
    };
    await fs.writeFile(reportPath, JSON.stringify(report, null, 2), 'utf8');

    let cliOut = '';
    const origOut = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      cliOut += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
      return true;
    }) as typeof process.stdout.write;
    try {
      await runCli(
        [
          'node',
          'lw',
          'mutation-import',
          reportPath,
          '--parent',
          parent,
          '--max',
          '2',
          '--min-survivors',
          '3',
          '--json',
        ],
        {
          serviceFactory: () =>
            new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true }),
          onAfterWrite: () => {},
        },
      );
    } finally {
      process.stdout.write = origOut;
    }

    const firstImport = JSON.parse(cliOut);
    expect(firstImport.ok).toBe(true);
    expect(firstImport.result.proposed).toHaveLength(2);
    expect(firstImport.result.eligibleFiles).toBe(3);

    const tickets = await orch.list();
    const proposals = tickets.filter((t) => t.status === 'proposed');
    expect(proposals).toHaveLength(2);
    expect(proposals[0]).toMatchObject({
      type: 'chore',
      role: 'solver',
      size: 'S',
      parent,
      title: 'Kill 5 surviving mutants in src/domain/first.ts',
    });
    expect(proposals[1]).toMatchObject({
      type: 'chore',
      role: 'solver',
      size: 'S',
      parent,
      title: 'Kill 4 surviving mutants in src/domain/second.ts',
    });

    const fullProposal = await orch.show(proposals[0]!.id);
    expect(fullProposal.sections.spec).toContain('ArithmeticOperator');
    expect(fullProposal.sections.spec).toContain(firstImport.result.reportHash);

    // Second import with the same --max proposes nothing new
    const secondImport = await orch.importMutationReport({
      reportPath,
      parent,
      max: 2,
      minSurvivors: 3,
    });
    expect(secondImport.proposed).toHaveLength(0);

    // Increasing max imports the remaining eligible file once, then repeats propose nothing
    const thirdImport = await orch.importMutationReport({
      reportPath,
      parent,
      max: 10,
      minSurvivors: 3,
    });
    expect(thirdImport.proposed).toHaveLength(1);
    expect(thirdImport.proposed[0]?.ticket.frontmatter.title).toBe(
      'Kill 3 surviving mutants in src/domain/third.ts',
    );

    const fourthImport = await orch.importMutationReport({
      reportPath,
      parent,
      max: 10,
      minSurvivors: 3,
    });
    expect(fourthImport.proposed).toHaveLength(0);
  });
});
