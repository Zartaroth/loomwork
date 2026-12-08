import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { FakeGitHubPort } from '../../../../core/src/github/__tests__/fake-github-port.ts';
import { FIVOLD_INIT_OPTIONS } from '../../../../core/src/test-support/fivold.ts';
import { runCli } from '../../main.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createTempGitWorkspace(): Promise<{ bareDir: string; mainDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-sync-cli-'));
  tempRoots.push(root);

  const bareDir = path.join(root, 'origin.git');
  const mainDir = path.join(root, 'repo');

  await git(root, ['init', '--bare', bareDir]);
  await git(root, ['clone', bareDir, mainDir]);
  await git(mainDir, ['config', 'user.name', 'Test User']);
  await git(mainDir, ['config', 'user.email', 'test@fivold.local']);
  await git(mainDir, ['checkout', '-b', 'develop']);
  await fs.writeFile(path.join(mainDir, 'README.md'), '# Temp Repo\n', 'utf8');
  await git(mainDir, ['add', 'README.md']);
  await git(mainDir, ['commit', '-m', 'chore: init temp repo']);
  await git(mainDir, ['push', '-u', 'origin', 'develop']);

  return { bareDir, mainDir };
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

const OPUS_ACTOR: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-opus',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: 'claude/claude-opus-5-5',
  reason: 'integration-test',
};

describe('CLI sync integration', () => {
  it('CLI sync --init, sync --dry-run, sync and auto-sync trigger after mutations', async () => {
    const { mainDir } = await createTempGitWorkspace();
    const svc = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });
    await svc.init(FIVOLD_INIT_OPTIONS);
    const fakeGh = new FakeGitHubPort();
    let afterWriteCalls = 0;

    const runWithCapture = async (argv: string[]) => {
      const chunks: string[] = [];
      const origWrite = process.stdout.write.bind(process.stdout);
      process.stdout.write = ((chunk: string | Uint8Array) => {
        chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
        return true;
      }) as typeof process.stdout.write;
      try {
        await runCli(argv, {
          serviceFactory: () => svc,
          githubFactory: () => fakeGh,
          onAfterWrite: () => {
            afterWriteCalls += 1;
          },
        });
        return chunks.join('');
      } finally {
        process.stdout.write = origWrite;
      }
    };

    const prevExit = process.exitCode;
    try {
      // Sin --init, sync normal falla con NOT_INITIALIZED
      const notInitJson = JSON.parse(
        await runWithCapture(['node', 'loomwork', 'sync', '--json']),
      ) as {
        ok: boolean;
        error: { code: string };
      };
      expect(process.exitCode).toBe(1);
      expect(notInitJson.ok).toBe(false);
      expect(notInitJson.error.code).toBe('NOT_INITIALIZED');
      process.exitCode = undefined;

      // Crear ticket por CLI dispara onAfterWrite exactamente una vez
      await runWithCapture([
        'node',
        'loomwork',
        'create',
        '--title',
        'Ticket CLI sync',
        '--type',
        'feature',
        '--phase',
        '0',
        '--area',
        'tools',
        '--json',
      ]);
      expect(afterWriteCalls).toBe(1);

      // sync --init --json (the test origin is not GitHub: explicit owner/repo)
      const initOut = JSON.parse(
        await runWithCapture([
          'node',
          'loomwork',
          'sync',
          '--init',
          '--owner',
          'Zartaroth',
          '--repo',
          'fivold-platform',
          '--json',
        ]),
      ) as { ok: boolean; mode: string; result: { createdProject: boolean } };
      expect(initOut.ok).toBe(true);
      expect(initOut.mode).toBe('init');
      expect(initOut.result.createdProject).toBe(true);

      // sync --dry-run --json no escribe en GitHub
      fakeGh.resetWriteCount();
      const dryOut = JSON.parse(
        await runWithCapture(['node', 'loomwork', 'sync', '--dry-run', '--json']),
      ) as { ok: boolean; result: { createdIssues: string[] } };
      expect(dryOut.ok).toBe(true);
      expect(dryOut.result.createdIssues).toEqual(['FIV-0001']);
      expect(fakeGh.writeCallCount).toBe(0);

      // sync --quiet no imprime nada y sincroniza realmente
      const quietText = await runWithCapture(['node', 'loomwork', 'sync', '--quiet']);
      expect(quietText).toBe('');
      expect(fakeGh.issues.size).toBe(1);
      expect(afterWriteCalls).toBe(1); // sync no dispara otro background sync
    } finally {
      process.exitCode = prevExit;
    }
  });
});
