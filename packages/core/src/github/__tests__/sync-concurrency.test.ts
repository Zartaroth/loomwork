import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../core/service.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';
import type { ActorContext } from '../../domain/types.ts';
import { withSyncLockOrCoalesce } from '../../infra/lock.ts';
import type { GitHubIssue, GitHubIssueCreateInput } from '../port.ts';
import { runGithubSync, runGithubSyncInit } from '../sync.ts';
import { FakeGitHubPort } from './fake-github-port.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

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
  reason: 'test',
};

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createInitializedRepo(): Promise<{ mainDir: string; service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-sync-lock-'));
  tempDirs.push(root);

  const mainDir = path.join(root, 'repo');
  await fs.mkdir(mainDir, { recursive: true });
  await git(mainDir, ['init', '-b', 'develop']);
  await git(mainDir, ['config', 'user.name', 'Test User']);
  await git(mainDir, ['config', 'user.email', 'test@fivold.local']);
  await fs.writeFile(path.join(mainDir, 'README.md'), '# Repo\n', 'utf8');
  await git(mainDir, ['add', 'README.md']);
  await git(mainDir, ['commit', '-m', 'chore: init']);
  await git(mainDir, [
    'remote',
    'add',
    'origin',
    'https://github.com/Zartaroth/fivold-platform.git',
  ]);

  const service = new BacklogService({
    cwd: mainDir,
    actorOverride: OPUS_ACTOR,
    disablePush: true,
  });
  await service.init(FIVOLD_INIT_OPTIONS);
  return { mainDir, service };
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('Exclusión mutua (.sync.lock), coalescencia (.sync-requested) y adopción de issues', () => {
  it('dos syncs concurrentes contra FakeGitHubPort crean un solo issue por ticket', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const baseFake = new FakeGitHubPort();
    await runGithubSyncInit(service, baseFake);

    await service.create({
      title: 'Ticket único concurrente',
      type: 'feature',
      phase: 0,
      area: ['tools'],
    });

    let enteredCreateResolve: (() => void) | undefined;
    const enteredCreate = new Promise<void>((resolve) => {
      enteredCreateResolve = resolve;
    });
    let releaseCreateResolve: (() => void) | undefined;
    const releaseCreate = new Promise<void>((resolve) => {
      releaseCreateResolve = resolve;
    });

    const originalCreateIssue = baseFake.createIssue.bind(baseFake);
    baseFake.createIssue = async (
      owner: string,
      repo: string,
      input: GitHubIssueCreateInput,
    ): Promise<GitHubIssue> => {
      enteredCreateResolve?.();
      await releaseCreate;
      return originalCreateIssue(owner, repo, input);
    };

    const sync1Promise = runGithubSync(service, baseFake);
    await enteredCreate;

    // Mientras sync1 retiene .sync.lock, sync2 debe coalescer y salir sin crear otro issue
    const sync2Result = await runGithubSync(service, baseFake);
    expect(sync2Result.coalesced).toBe(true);
    expect(sync2Result.createdIssues).toEqual([]);
    expect(existsSync(path.join(mainDir, '.loomwork', '.sync-requested'))).toBe(true);

    releaseCreateResolve?.();
    const sync1Result = await sync1Promise;

    expect(sync1Result.coalesced).toBe(false);
    expect(sync1Result.extraPasses).toBe(1);
    expect(sync1Result.createdIssues).toEqual(['FIV-0001']);
    expect(baseFake.issues.size).toBe(1);
    expect(existsSync(path.join(mainDir, '.loomwork', '.sync.lock'))).toBe(false);
    expect(existsSync(path.join(mainDir, '.loomwork', '.sync-requested'))).toBe(false);
  });

  it('una petición durante un sync produce exactamente una pasada extra y recoge tickets nuevos', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    await service.create({ title: 'Primer ticket', type: 'feature', phase: 0, area: ['tools'] });

    let passCount = 0;
    let firstPassCreateEnteredResolve: (() => void) | undefined;
    const firstPassCreateEntered = new Promise<void>((resolve) => {
      firstPassCreateEnteredResolve = resolve;
    });
    let releaseFirstPassResolve: (() => void) | undefined;
    const releaseFirstPass = new Promise<void>((resolve) => {
      releaseFirstPassResolve = resolve;
    });

    const origListIssues = fakeGh.listIssues.bind(fakeGh);
    fakeGh.listIssues = async () => {
      passCount += 1;
      if (passCount === 1) {
        firstPassCreateEnteredResolve?.();
        await releaseFirstPass;
      }
      return origListIssues();
    };

    const firstSyncPromise = runGithubSync(service, fakeGh);
    await firstPassCreateEntered;

    // Durante la primera pasada se crea un segundo ticket y llegan dos peticiones concurrentes
    await service.create({ title: 'Segundo ticket', type: 'bug', phase: 0, area: ['tools'] });
    const [coalescedA, coalescedB] = await Promise.all([
      runGithubSync(service, fakeGh),
      runGithubSync(service, fakeGh),
    ]);
    expect(coalescedA.coalesced).toBe(true);
    expect(coalescedB.coalesced).toBe(true);

    releaseFirstPassResolve?.();
    const result = await firstSyncPromise;

    expect(result.coalesced).toBe(false);
    expect(result.extraPasses).toBe(1);
    expect(passCount).toBe(2);
    expect(fakeGh.issues.size).toBe(2);
    expect(result.createdIssues.sort()).toEqual(['FIV-0001', 'FIV-0002']);
    expect(existsSync(path.join(mainDir, '.loomwork', '.sync-requested'))).toBe(false);
  });

  it('adopta un issue [FIV-NNNN] existente (abierto o cerrado) cuando el ticket no tiene github guardado', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    await service.create({
      title: 'Ticket abierto previo',
      type: 'feature',
      phase: 1,
      area: ['api'],
    });
    await service.create({
      title: 'Ticket cerrado previo',
      type: 'fix',
      phase: 1,
      area: ['panel'],
    });

    // Pre-sembramos issues existentes sin referencia `github:` en los tickets (simulando fallo tras crear)
    fakeGh.issues.set(42, {
      number: 42,
      nodeId: 'I_existing_42',
      title: '[FIV-0001] Título antiguo',
      body: 'Viejo',
      state: 'open',
      stateReason: null,
      labels: [],
      milestoneNumber: null,
    });
    fakeGh.issues.set(43, {
      number: 43,
      nodeId: 'I_existing_43',
      title: '[FIV-0002] Cerrado antes',
      body: 'Viejo',
      state: 'closed',
      stateReason: 'not_planned',
      labels: [],
      milestoneNumber: null,
    });

    const res = await runGithubSync(service, fakeGh);
    expect(res.createdIssues).toEqual([]);
    expect(res.updatedIssues.sort()).toEqual(['FIV-0001', 'FIV-0002']);
    expect(res.reopenedIssues).toEqual(['FIV-0002']);
    expect(fakeGh.issues.size).toBe(2);

    const t1 = await service.show('FIV-0001');
    const t2 = await service.show('FIV-0002');
    expect(t1.frontmatter.github?.issue).toBe(42);
    expect(t2.frontmatter.github?.issue).toBe(43);
    expect(fakeGh.issues.get(43)?.state).toBe('open');
    expect(fakeGh.issues.get(43)?.stateReason).toBe('reopened');
  });

  it('init añade de forma idempotente .sync.lock y .sync-requested a una .gitignore existente y caduca bloqueos huérfanos', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const backlogDir = path.join(mainDir, '.loomwork');
    const gitignorePath = path.join(backlogDir, '.gitignore');

    // Simulamos una .gitignore antigua de BK-1 sin las entradas de sync
    await fs.writeFile(gitignorePath, '.lock\n.push-pending\n', 'utf8');
    await git(backlogDir, ['add', '.gitignore']);
    await git(backlogDir, ['commit', '-m', 'chore(backlog): simular gitignore previa']);

    const firstInit = await service.init(FIVOLD_INIT_OPTIONS);
    expect(firstInit.alreadyInitialized).toBe(false);
    expect(firstInit.createdFiles).toEqual(['.gitignore']);
    expect(firstInit.commitSha).toBeTruthy();

    const updatedGitignore = await fs.readFile(gitignorePath, 'utf8');
    expect(updatedGitignore).toContain('.lock');
    expect(updatedGitignore).toContain('.push-pending');
    expect(updatedGitignore).toContain('.sync.lock');
    expect(updatedGitignore).toContain('.sync-requested');

    // Segunda llamada a init: idempotente
    const secondInit = await service.init(FIVOLD_INIT_OPTIONS);
    expect(secondInit.alreadyInitialized).toBe(true);
    expect(secondInit.createdFiles).toEqual([]);
    expect(secondInit.commitSha).toBeNull();

    // Recuperación de .sync.lock caducado + límite de maxExtraPasses sin bucle infinito
    await fs.writeFile(
      path.join(backlogDir, '.sync.lock'),
      JSON.stringify({
        token: 'orphan-sync',
        pid: 999999,
        owner: 'dead',
        acquiredAt: '2026-12-03T00:00:00.000Z',
        expiresAt: Date.now() - 1000,
      }),
      'utf8',
    );

    const passesSeen: number[] = [];
    const lockRes = await withSyncLockOrCoalesce(
      backlogDir,
      async (passIndex) => {
        passesSeen.push(passIndex);
        // Simulamos peticiones continuas en cada pasada para verificar el tope maxExtraPasses
        await fs.writeFile(path.join(backlogDir, '.sync-requested'), '1\n', 'utf8');
        return passIndex;
      },
      { staleMs: 5_000, maxExtraPasses: 2 },
    );

    expect(lockRes.coalesced).toBe(false);
    expect(lockRes.extraPasses).toBe(2);
    expect(passesSeen).toEqual([0, 1, 2]);
    expect(existsSync(path.join(backlogDir, '.sync.lock'))).toBe(false);
    expect(existsSync(path.join(backlogDir, '.sync-requested'))).toBe(false);
  });

  it('--dry-run no crea ni espera .sync.lock ni escribe .sync-requested aunque haya un bloqueo activo', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);
    await service.create({ title: 'Ticket dry-run', type: 'chore', phase: 0, area: ['tools'] });

    const backlogDir = path.join(mainDir, '.loomwork');
    const lockPath = path.join(backlogDir, '.sync.lock');
    await fs.writeFile(
      lockPath,
      JSON.stringify({
        token: 'active',
        pid: process.pid,
        owner: 'other',
        acquiredAt: new Date().toISOString(),
        expiresAt: Date.now() + 60_000,
      }),
      'utf8',
    );

    const dryRes = await runGithubSync(service, fakeGh, { dryRun: true });
    expect(dryRes.dryRun).toBe(true);
    expect(dryRes.coalesced).toBe(false);
    expect(dryRes.createdIssues).toEqual(['FIV-0001']);
    expect(existsSync(path.join(backlogDir, '.sync-requested'))).toBe(false);
    expect(existsSync(lockPath)).toBe(true);
  });
});
