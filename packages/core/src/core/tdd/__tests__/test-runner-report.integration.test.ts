import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  readBacklogConfig,
  writeBacklogConfig,
  type ActorContext,
} from '../../../index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

function makeActor(role: ActorContext['role'], name: ActorContext['actor']): ActorContext {
  return {
    role,
    tier: null,
    actor: name,
    ownedTicketId: null,
    rule: 'override',
    worktree: null,
    sessionId: null,
    dispatchId: null,
    terminalHandle: null,
    orcaAgent: null,
    reason: 'test',
  };
}

describe('report preservation after verify (LW-0029)', () => {
  it('report keeps Test contract and Evidence tables owned by verify and replaces only free text', async () => {
    const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-report-verify-'));
    tempRoots.push(repoDir);
    await git(repoDir, ['init', '-b', 'develop']);
    await git(repoDir, ['config', 'user.name', 'Test User']);
    await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
    await git(repoDir, ['add', 'README.md']);
    await git(repoDir, ['commit', '-m', 'chore: init']);

    const orch = new BacklogService({
      cwd: repoDir,
      actorOverride: makeActor('orchestrator', 'orchestrator'),
      disablePush: true,
    });
    await orch.init({ name: 'report-test', prefix: 'LW', areas: ['core'] });
    const backlogDir = path.join(repoDir, '.loomwork');
    const config = await readBacklogConfig(backlogDir);
    config.tdd = {
      baseBranch: 'develop',
      relatedCommand: 'node -e "process.exit(0)"',
      testCommand: 'node -e "process.exit(0)"',
      checks: {
        core: ['node -e "process.exit(0)"'],
      },
    };
    await writeBacklogConfig(backlogDir, config);
    await git(backlogDir, ['add', 'loomwork.yaml']);
    await git(backlogDir, ['commit', '-m', 'chore: configure verify commands']);

    const { ticket } = await orch.create({
      title: 'Preserve verify tables',
      type: 'feature',
      size: 'M',
      area: ['core'],
      spec: READY_SPEC,
    });
    const id = ticket.frontmatter.id;
    await orch.move(id, 'ready');
    await orch.assign(id, `ctx_${id}`, `sess_${id}`, repoDir);
    const worker = new BacklogService({
      cwd: repoDir,
      actorOverride: {
        ...makeActor('worker', 'worker:builder'),
        worktree: repoDir,
        ownedTicketId: id,
        dispatchId: `ctx_${id}`,
        sessionId: `sess_${id}`,
      },
      disablePush: true,
    });
    await worker.start(id);
    await worker.plan(id, '- [ ] T1 implement\n');
    await worker.planSubmit(id);
    await worker.report(id, 'Old free notes.\n\n### Notes\n\nStale section.');

    await fs.mkdir(path.join(repoDir, 'src'), { recursive: true });
    await fs.writeFile(
      path.join(repoDir, 'src/feat.test.ts'),
      "import { expect, it } from 'vitest';\nit('AC1', () => {\n  expect(1).toBe(1);\n});\n",
      'utf8',
    );
    await git(repoDir, ['add', 'src/feat.test.ts']);
    await git(repoDir, ['commit', '-m', 'test: red']);
    await worker.red(id);

    const verified = await worker.verify(id);
    expect(verified.ok).toBe(true);

    const updated = await worker.report(
      id,
      '## Report\n\nFinal summary for reviewer.\n\n### Test contract\n\nSpoofed table',
    );
    const report = updated.ticket.sections.report;
    expect(report).toContain('Final summary for reviewer.');
    expect(report).not.toContain('Old free notes.');
    expect(report).not.toContain('Stale section.');
    expect(report).not.toContain('Spoofed table');
    expect(report).toContain('### Test contract');
    expect(report).toContain('`src/feat.test.ts` | ok');
    expect(report).toContain('### Evidence');
    expect(report).toContain(`.loomwork/runs/${id}/1.log`);
    expect(report).toContain(`.loomwork/runs/${id}/3.log`);
  });
});
