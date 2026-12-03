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
import { BacklogService } from '../service.ts';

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
  role: 'opus',
  actor: 'opus',
  sessionId: 'sess-opus',
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: 'claude/claude-opus-5-5',
  reason: 'integration-test',
};

const AGY_ACTOR: ActorContext = {
  role: 'worker',
  actor: 'agy',
  sessionId: 'sess-agy',
  dispatchId: 'ctx_agy',
  terminalHandle: 'structworker_agy',
  orcaAgent: 'antigravity/gemini-4-hydrogen',
  reason: 'integration-test',
};

const TITULAR_ACTOR: ActorContext = {
  role: 'titular',
  actor: 'titular',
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

    const firstInit = await opusSvc.init();
    expect(firstInit.createdBranch).toBe(true);
    expect(firstInit.createdWorktree).toBe(true);
    expect(firstInit.alreadyInitialized).toBe(false);
    expect(existsSync(path.join(mainDir, '.backlog', 'backlog.yaml'))).toBe(true);
    expect(existsSync(path.join(mainDir, '.backlog', 'README.md'))).toBe(true);
    expect(existsSync(path.join(mainDir, '.backlog', 'next-id'))).toBe(true);

    // La rama activa en mainDir sigue siendo develop
    expect(await git(mainDir, ['branch', '--show-current'])).toBe('develop');

    // Segunda llamada a init: idempotente
    const secondInit = await opusSvc.init();
    expect(secondInit.alreadyInitialized).toBe(true);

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
      phase: 1,
      area: ['api'],
      body: '## Objetivo\n\nTicket base.\n',
    });
    expect(t1.ticket.frontmatter.id).toBe('FIV-0001');

    const t2 = await opusFromChild.create({
      title: 'Pantalla clientes',
      type: 'feature',
      phase: 1,
      area: ['panel'],
      deps: ['FIV-0001'],
    });
    expect(t2.ticket.frontmatter.id).toBe('FIV-0002');

    // FIV-0002 no puede pasar a listo mientras FIV-0001 no esté hecho
    await expect(opusFromChild.move('FIV-0002', 'listo')).rejects.toThrowError(BacklogError);

    // Flujo completo de FIV-0001
    await opusFromChild.move('FIV-0001', 'listo');
    await opusFromChild.assign('FIV-0001', 'ctx_agy', 'sess-agy');
    await agyFromChild.start('FIV-0001', { branch: 'feature/base-api' });
    await agyFromChild.block('FIV-0001', 'esperando definición');
    await agyFromChild.unblock('FIV-0001');
    await agyFromChild.comment('FIV-0001', 'Listo para revisión');
    await agyFromChild.propose({
      parent: 'FIV-0001',
      type: 'bug',
      title: 'Arreglar validación detectada',
    });
    await opusFromChild.approve('FIV-0003');
    await agyFromChild.review('FIV-0001', 1);
    await titularFromChild.move('FIV-0001', 'hecho');

    // Ahora FIV-0002 sí puede pasar a listo
    await opusFromChild.move('FIV-0002', 'listo');

    const check = await opusFromChild.check();
    expect(check.ok).toBe(true);
    expect(check.ticketCount).toBe(3);

    const logOutput = await git(path.join(mainDir, '.backlog'), ['log', '--oneline']);
    expect(logOutput).toContain('chore(backlog): FIV-0001 en-curso → en-revision [agy]');
    expect(logOutput).toContain('chore(backlog): inicializar rama y configuración del backlog');
  });

  it('serializa operaciones concurrentes en git sin perder commits ni colisionar IDs', async () => {
    const { mainDir } = await createTempGitWorkspace();
    const svc = new BacklogService({
      cwd: mainDir,
      actorOverride: OPUS_ACTOR,
      disablePush: true,
    });
    await svc.init();

    const results = await Promise.all(
      [1, 2, 3, 4, 5].map((n) =>
        new BacklogService({
          cwd: mainDir,
          actorOverride: OPUS_ACTOR,
          disablePush: true,
        }).create({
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

  it('sync devuelve pendiente de BK-2 con código de salida distinto de 0', async () => {
    const prevExit = process.exitCode;
    const chunks: string[] = [];
    const origWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = ((chunk: string | Uint8Array) => {
      chunks.push(typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'));
      return true;
    }) as typeof process.stdout.write;

    try {
      await runCli(['node', 'backlog', 'sync', '--json']);
      expect(process.exitCode).toBe(1);
      const out = JSON.parse(chunks.join('')) as { ok: boolean; error: { message: string } };
      expect(out.ok).toBe(false);
      expect(out.error.message).toContain('pendiente de BK-2');
    } finally {
      process.stdout.write = origWrite;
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
    await svc.init();

    // Rompemos temporalmente el remoto para provocar fallo en el push en segundo plano
    await git(mainDir, ['remote', 'set-url', 'origin', path.join(mainDir, 'missing.git')]);
    const res1 = await svc.create({
      title: 'Push fallido',
      type: 'chore',
      phase: 0,
    });
    expect(res1.pushStarted).toBe(true);

    // Esperamos brevemente a que el proceso sh en segundo plano marque .push-pending
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(existsSync(path.join(mainDir, '.backlog', '.push-pending'))).toBe(true);

    // Restauramos origin al repo bare temporal y ejecutamos la siguiente operación
    await git(mainDir, ['remote', 'set-url', 'origin', bareDir]);
    const res2 = await svc.create({
      title: 'Push recuperado',
      type: 'chore',
      phase: 0,
    });
    expect(res2.pushStarted).toBe(true);
    expect(res2.retriedPendingPush).toBe(true);

    // Esperamos brevemente a que el push en segundo plano complete y limpie .push-pending
    for (let i = 0; i < 20; i += 1) {
      if (!existsSync(path.join(mainDir, '.backlog', '.push-pending'))) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    expect(existsSync(path.join(mainDir, '.backlog', '.push-pending'))).toBe(false);
    const remoteHeads = await git(bareDir, ['branch', '--list', 'backlog']);
    expect(remoteHeads).toContain('backlog');
  });
});
