import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { runCli } from '../../cli/main.ts';
import { BacklogError } from '../../domain/errors.ts';
import type { ActorContext } from '../../domain/types.ts';
import { FakeGitHubPort } from '../../github/__tests__/fake-github-port.ts';
import { BacklogService } from '../service.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';
import { READY_SPEC } from '../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createTempGitWorkspace(): Promise<{ bareDir: string; mainDir: string }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-git-int-'));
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

const AGY_ACTOR: ActorContext = {
  role: 'worker',
  tier: 'builder',
  actor: 'worker:builder',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: 'sess-agy',
  dispatchId: 'ctx_agy',
  terminalHandle: 'structworker_agy',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'integration-test',
};

const TITULAR_ACTOR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'integration-test',
};

describe('Integración Git del backlog contra repositorio temporal', () => {
  it('ejecuta init idempotente, opera desde otro worktree, registra commits y pasa check', async () => {
    const { mainDir } = await createTempGitWorkspace();

    const opusSvc = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });

    const firstInit = await opusSvc.init(FIVOLD_INIT_OPTIONS);
    expect(firstInit.createdBranch).toBe(true);
    expect(firstInit.createdWorktree).toBe(true);
    expect(firstInit.alreadyInitialized).toBe(false);
    expect(existsSync(path.join(mainDir, '.loomwork', 'loomwork.yaml'))).toBe(true);
    expect(existsSync(path.join(mainDir, '.loomwork', 'README.md'))).toBe(true);
    expect(existsSync(path.join(mainDir, '.loomwork', 'next-id'))).toBe(true);

    // La rama activa en mainDir sigue siendo develop
    expect(await git(mainDir, ['branch', '--show-current'])).toBe('develop');

    // Segunda llamada a init: idempotente
    const secondInit = await opusSvc.init(FIVOLD_INIT_OPTIONS);
    expect(secondInit.alreadyInitialized).toBe(true);

    // Simular un .gitignore existente sin tablero.fivoldboard ni newline final y verificar idempotencia
    const gitignorePath = path.join(mainDir, '.loomwork', '.gitignore');
    await fs.writeFile(gitignorePath, '.lock\n.push-pending', 'utf8');
    await opusSvc.init(FIVOLD_INIT_OPTIONS);
    await opusSvc.init(FIVOLD_INIT_OPTIONS);
    const gitignoreLines = (await fs.readFile(gitignorePath, 'utf8'))
      .split(/\r?\n/)
      .filter(Boolean);
    expect(gitignoreLines.filter((line) => line === 'tablero.fivoldboard')).toHaveLength(1);
    expect(gitignoreLines).toContain('.sync.lock');
    expect(gitignoreLines).toContain('.sync-requested');
    expect(
      await git(path.join(mainDir, '.loomwork'), ['check-ignore', 'tablero.fivoldboard']),
    ).toBe('tablero.fivoldboard');

    // Creamos un worktree secundario como los de Orca y operamos desde ahí
    const childWorktree = path.join(path.dirname(mainDir), 'wt-feature');
    await git(mainDir, ['worktree', 'add', '-b', 'feature/test-wt', childWorktree, 'develop']);

    const opusFromChild = new BacklogService({
      cwd: childWorktree,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });
    const agyFromChild = new BacklogService({
      cwd: childWorktree,
      actorOverride: AGY_ACTOR,
      disablePush: true,
    });
    const titularFromChild = new BacklogService({
      cwd: childWorktree,
      actorOverride: TITULAR_ACTOR,
      disablePush: true,
    });

    const t1 = await opusFromChild.create({
      title: 'Base API',
      type: 'feature',
      size: 'S',
      phase: 1,
      area: ['api'],
      body: `${READY_SPEC}\n\nTicket base.\n`,
    });
    expect(t1.ticket.frontmatter.id).toBe('FIV-0001');

    const t2 = await opusFromChild.create({
      spec: READY_SPEC,
      title: 'Pantalla clientes',
      type: 'feature',
      phase: 1,
      area: ['panel'],
      deps: ['FIV-0001'],
    });
    expect(t2.ticket.frontmatter.id).toBe('FIV-0002');

    // FIV-0002 no puede pasar a ready mientras FIV-0001 no esté done
    await expect(opusFromChild.move('FIV-0002', 'ready')).rejects.toThrowError(BacklogError);

    // Flujo completo de FIV-0001
    await opusFromChild.move('FIV-0001', 'ready');
    await opusFromChild.assign('FIV-0001', 'ctx_agy', 'sess-agy');
    await agyFromChild.start('FIV-0001', { branch: 'feature/base-api' });
    await agyFromChild.plan('FIV-0001', '- [ ] T1 Implementar base API');
    await agyFromChild.planSubmit('FIV-0001');
    await agyFromChild.task('FIV-0001', 'T1', { done: true });
    await agyFromChild.block('FIV-0001', 'esperando definición');
    await agyFromChild.unblock('FIV-0001');
    await agyFromChild.comment('FIV-0001', 'Listo para revisión');
    await agyFromChild.propose({
      parent: 'FIV-0001',
      type: 'bug',
      title: 'Arreglar validación detectada',
    });
    await opusFromChild.approve('FIV-0003');
    await agyFromChild.report('FIV-0001', 'Tests en verde.');
    await agyFromChild.review('FIV-0001', 1);
    await titularFromChild.move('FIV-0001', 'done');

    // Ahora FIV-0002 sí puede pasar a ready
    await opusFromChild.move('FIV-0002', 'ready');

    const check = await opusFromChild.check();
    expect(check.ok).toBe(true);
    expect(check.ticketCount).toBe(3);

    const logOutput = await git(path.join(mainDir, '.loomwork'), ['log', '--oneline']);
    expect(logOutput).toContain(
      'chore(backlog): FIV-0001 in-progress → in-review [worker:builder]',
    );
    expect(logOutput).toContain('chore(backlog): inicializar rama y configuración del backlog');
  });

  it('serializa operaciones concurrentes en git sin perder commits ni colisionar IDs', async () => {
    const { mainDir } = await createTempGitWorkspace();
    const svc = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });
    await svc.init(FIVOLD_INIT_OPTIONS);

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        new BacklogService({
          cwd: mainDir,
          actorOverride: OPUS_ACTOR,
          disablePush: true,
        }).create({
          spec: READY_SPEC,
          title: `Ticket concurrente ${n}`,
          type: 'chore',
          phase: 0,
          area: ['tools'],
        }),
      ),
    );

    const ids = results.map((r) => r.ticket.frontmatter.id).sort();
    expect(ids).toEqual(['FIV-0001', 'FIV-0002', 'FIV-0003', 'FIV-0004', 'FIV-0005']);

    const check = await svc.check();
    expect(check.ok).toBe(true);
    expect(check.ticketCount).toBe(5);
  });

  it('CLI sync --init, sync --dry-run, sync y disparo de auto-sync tras mutaciones', async () => {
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
        await runWithCapture(['node', 'backlog', 'sync', '--json']),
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
        'backlog',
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

      // sync --init --json (el origin del test no es de GitHub: owner/repo explícitos)
      const initOut = JSON.parse(
        await runWithCapture([
          'node',
          'backlog',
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
        await runWithCapture(['node', 'backlog', 'sync', '--dry-run', '--json']),
      ) as { ok: boolean; result: { createdIssues: string[] } };
      expect(dryOut.ok).toBe(true);
      expect(dryOut.result.createdIssues).toEqual(['FIV-0001']);
      expect(fakeGh.writeCallCount).toBe(0);

      // sync --quiet no imprime nada y sincroniza realmente
      const quietText = await runWithCapture(['node', 'backlog', 'sync', '--quiet']);
      expect(quietText).toBe('');
      expect(fakeGh.issues.size).toBe(1);
      expect(afterWriteCalls).toBe(1); // sync no dispara otro background sync
    } finally {
      process.exitCode = prevExit;
    }
  });

  it('reintenta en la siguiente operación si un push en segundo plano falló', async () => {
    const { bareDir, mainDir } = await createTempGitWorkspace();
    const svc = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: false,
    });
    await svc.init(FIVOLD_INIT_OPTIONS);

    // Rompemos temporalmente el remoto para provocar fallo en el push en segundo plano
    await git(mainDir, ['remote', 'set-url', 'origin', path.join(mainDir, 'missing.git')]);
    const res1 = await svc.create({
      spec: READY_SPEC,
      title: 'Push fallido',
      type: 'chore',
      phase: 0,
    });
    expect(res1.pushStarted).toBe(true);

    // Esperamos brevemente a que el proceso sh en segundo plano marque .push-pending
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(existsSync(path.join(mainDir, '.loomwork', '.push-pending'))).toBe(true);

    // Restauramos origin al repo bare temporal y ejecutamos la siguiente operación
    await git(mainDir, ['remote', 'set-url', 'origin', bareDir]);
    const res2 = await svc.create({
      spec: READY_SPEC,
      title: 'Push recuperado',
      type: 'chore',
      phase: 0,
    });
    expect(res2.pushStarted).toBe(true);
    expect(res2.retriedPendingPush).toBe(true);

    // Esperamos brevemente a que el push en segundo plano complete y limpie .push-pending
    for (let i = 0; i < 20; i += 1) {
      if (!existsSync(path.join(mainDir, '.loomwork', '.push-pending'))) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(existsSync(path.join(mainDir, '.loomwork', '.push-pending'))).toBe(false);
    const remoteHeads = await git(bareDir, ['branch', '--list', 'loomwork']);
    expect(remoteHeads).toContain('loomwork');
  });
});
