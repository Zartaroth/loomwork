import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService } from '../../core/service.ts';
import { FIVOLD_INIT_OPTIONS } from '../../test-support/fivold.ts';
import type { ActorContext } from '../../domain/types.ts';
import { PROJECT_FIELD_NAMES } from '../mapping.ts';
import { runGithubSync, runGithubSyncInit } from '../sync.ts';
import { FakeGitHubPort } from './fake-github-port.ts';
import { READY_SPEC } from '../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempDirs: string[] = [];

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

async function createInitializedRepo(): Promise<{ mainDir: string; service: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'backlog-gh-sync-'));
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
  reason: 'test',
};

describe('Sincronización GitHub Projects con doble de GitHubPort', () => {
  it('sync --init es idempotente y crea Project v2, campos, etiquetas y milestones guardando ids en backlog.yaml', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();

    const first = await runGithubSyncInit(service, fakeGh);
    expect(first.owner).toBe('Zartaroth');
    expect(first.repo).toBe('fivold-platform');
    expect(first.projectTitle).toBe('fivold-platform · Backlog');
    expect(first.createdProject).toBe(true);
    expect(first.createdFields).toEqual([
      PROJECT_FIELD_NAMES.estado,
      PROJECT_FIELD_NAMES.fase,
      PROJECT_FIELD_NAMES.agente,
      PROJECT_FIELD_NAMES.tamano,
      PROJECT_FIELD_NAMES.prioridad,
      PROJECT_FIELD_NAMES.areas,
    ]);
    expect(first.createdLabels).toContain('tipo:feature');
    expect(first.createdLabels).toContain('area:api');
    expect(first.createdLabels).toContain('role:builder');
    expect(first.createdMilestones).toContain('Fase 0 · Base');
    expect(first.createdMilestones).toContain('Fase 1 · Comercial');
    expect(first.configUpdated).toBe(true);
    expect(first.commitSha).toBeTruthy();

    const cfg = await service.getConfig();
    expect(cfg.github.owner).toBe('Zartaroth');
    expect(cfg.github.repo).toBe('fivold-platform');
    expect(cfg.github.projectId).toBe(first.projectId);
    expect(cfg.github.projectNumber).toBe(1);
    expect(Object.keys(cfg.github.fieldIds)).toEqual([
      'estado',
      'fase',
      'agente',
      'tamano',
      'prioridad',
      'areas',
    ]);

    // Segunda pasada: completamente idempotente
    fakeGh.resetWriteCount();
    const second = await runGithubSyncInit(service, fakeGh);
    expect(second.createdProject).toBe(false);
    expect(second.linkedRepository).toBe(false);
    expect(second.createdFields).toEqual([]);
    expect(second.updatedFields).toEqual([]);
    expect(second.createdLabels).toEqual([]);
    expect(second.updatedLabels).toEqual([]);
    expect(second.createdMilestones).toEqual([]);
    expect(second.updatedMilestones).toEqual([]);
    expect(second.configUpdated).toBe(false);
    expect(second.commitSha).toBeNull();
    expect(fakeGh.writeCallCount).toBe(0);
  });

  it('traduce ticket → issue, etiquetas, milestone y campos, omite propuestas y es idempotente', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    await service.create({
      title: 'API de clientes',
      type: 'feature',
      phase: 1,
      area: ['api', 'e2e'],
      role: 'builder',
      size: 'L',
      priority: 'alta',
      body: `${READY_SPEC}\n\nImplementar endpoints de clientes.\n`,
    });
    await service.move('FIV-0001', 'ready');
    await service.assign('FIV-0001', 'ctx_agy', 'sess-agy');

    // Propuesta que NO debe sincronizarse
    await service.asActor(AGY_ACTOR).propose({
      parent: 'FIV-0001',
      type: 'bug',
      title: 'Propuesta pendiente',
    });

    // Ticket sin fase (phase: null)
    await service.create({
      spec: READY_SPEC,
      title: 'DPoP navegador',
      type: 'chore',
      phase: null,
      area: ['packages'],
      role: 'solver',
      size: 'S',
      priority: 'baja',
    });

    const firstSync = await runGithubSync(service, fakeGh);
    expect(firstSync.skippedProposals).toEqual(['FIV-0002']);
    expect(firstSync.createdIssues).toEqual(['FIV-0001', 'FIV-0003']);
    expect(firstSync.addedProjectItems).toEqual(['FIV-0001', 'FIV-0003']);
    expect(firstSync.savedTicketRefs).toEqual(['FIV-0001', 'FIV-0003']);
    expect(firstSync.commitSha).toBeTruthy();

    // Verificar issue y campos del ticket FIV-0001
    const issue1 = [...fakeGh.issues.values()].find(
      (i) => i.title === '[FIV-0001] API de clientes',
    );
    expect(issue1).toBeDefined();
    expect(issue1?.labels).toEqual(['area:api', 'area:e2e', 'role:builder', 'tipo:feature']);
    expect(issue1?.milestoneNumber).toBe(2); // Fase 1 · Comercial
    expect(issue1?.body).toContain('blob/backlog/tickets/FIV-0001.md');
    expect(issue1?.body).toContain('Implementar endpoints de clientes.');
    expect(issue1?.state).toBe('open');

    // Verificar issue sin fase (milestone null, campo Fase = Sin fase)
    const issue3 = [...fakeGh.issues.values()].find((i) => i.title === '[FIV-0003] DPoP navegador');
    expect(issue3?.milestoneNumber).toBeNull();

    const project = [...fakeGh.projects.values()][0];
    const item1 = project?.items.find((i) => i.issueNumber === issue1?.number);
    const values1 = new Map(
      (item1?.fieldValues ?? []).map((fv) => [
        fv.fieldName,
        fv.kind === 'single_select' ? fv.name : fv.text,
      ]),
    );
    expect(values1.get('Estado')).toBe('Ready');
    expect(values1.get('Fase')).toBe('Fase 1 · Comercial');
    expect(values1.get('Agente')).toBe('builder');
    expect(values1.get('Tamaño')).toBe('L');
    expect(values1.get('Prioridad')).toBe('alta');
    expect(values1.get('Áreas')).toBe('api, e2e');

    const item3 = project?.items.find((i) => i.issueNumber === issue3?.number);
    const values3 = new Map(
      (item3?.fieldValues ?? []).map((fv) => [
        fv.fieldName,
        fv.kind === 'single_select' ? fv.name : fv.text,
      ]),
    );
    expect(values3.get('Fase')).toBe('Sin fase');

    const savedT1 = await service.show('FIV-0001');
    expect(savedT1.frontmatter.github).toEqual({ issue: issue1?.number, item: item1?.id });
    const savedT2 = await service.show('FIV-0002');
    expect(savedT2.frontmatter.github).toBeNull();

    // Segunda pasada: 0 escrituras en GitHub, 0 commits
    fakeGh.resetWriteCount();
    const secondSync = await runGithubSync(service, fakeGh);
    expect(secondSync.createdIssues).toEqual([]);
    expect(secondSync.updatedIssues).toEqual([]);
    expect(secondSync.closedIssues).toEqual([]);
    expect(secondSync.reopenedIssues).toEqual([]);
    expect(secondSync.addedProjectItems).toEqual([]);
    expect(secondSync.updatedProjectItems).toEqual([]);
    expect(secondSync.savedTicketRefs).toEqual([]);
    expect(secondSync.unchangedCount).toBe(2);
    expect(secondSync.commitSha).toBeNull();
    expect(fakeGh.writeCallCount).toBe(0);

    // Check del backlog sigue en verde
    expect((await service.check()).ok).toBe(true);
  });

  it('cierra issues en descartado/hecho (not_planned/completed) y los reabre si vuelven atrás', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    await service.create({
      spec: READY_SPEC,
      title: 'Ticket reabrible',
      type: 'fix',
      phase: 0,
      area: ['tools'],
    });
    await runGithubSync(service, fakeGh);

    // Descartar -> closed (not_planned)
    await service.discard('FIV-0001', 'Ya no hace falta');
    const closedSync = await runGithubSync(service, fakeGh);
    expect(closedSync.closedIssues).toEqual(['FIV-0001']);
    const issueClosed = fakeGh.issues.get(1);
    expect(issueClosed?.state).toBe('closed');
    expect(issueClosed?.stateReason).toBe('not_planned');

    // Reabrir (descartado -> backlog) -> open (reopened)
    await service.move('FIV-0001', 'backlog', { reason: 'Vuelve a ser necesario' });
    const reopenedSync = await runGithubSync(service, fakeGh);
    expect(reopenedSync.reopenedIssues).toEqual(['FIV-0001']);
    const issueReopened = fakeGh.issues.get(1);
    expect(issueReopened?.state).toBe('open');
    expect(issueReopened?.stateReason).toBe('reopened');
  });

  it('transiciona PR fusionado en in-review a done con actor sistema y avisa sin mover si está en in-progress', async () => {
    const { service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    // Ticket 1 en in-review con PR #26 fusionado
    await service.create({
      spec: READY_SPEC,
      title: 'PR listo para cerrar',
      type: 'feature',
      size: 'S',
      phase: 1,
      area: ['api'],
    });
    await service.move('FIV-0001', 'ready');
    await service.assign('FIV-0001', 'ctx_agy', 'sess-agy');
    await service.asActor(AGY_ACTOR).start('FIV-0001');
    await service.asActor(AGY_ACTOR).plan('FIV-0001', '- [ ] T1 Implementar PR');
    await service.asActor(AGY_ACTOR).planSubmit('FIV-0001');
    await service.asActor(AGY_ACTOR).report('FIV-0001', 'Evidencia PR #26');
    await service.asActor(AGY_ACTOR).review('FIV-0001', 26);

    // Ticket 2 en in-progress con PR #27 ya fusionado (debe avisar y NO mover)
    await service.create({
      spec: READY_SPEC,
      title: 'PR fusionado aún in-progress',
      type: 'fix',
      phase: 1,
      area: ['api'],
    });
    await service.move('FIV-0002', 'ready');
    await service.edit('FIV-0002', { pr: 27 });
    await service.move('FIV-0002', 'planning');
    await service.plan('FIV-0002', '- [ ] T1 Arreglar endpoint');
    await service.move('FIV-0002', 'in-progress');

    fakeGh.pullRequests.set(26, {
      number: 26,
      state: 'closed',
      merged: true,
      mergedAt: '2026-12-03T18:00:00Z',
      url: 'https://github.com/Zartaroth/fivold-platform/pull/26',
    });
    fakeGh.pullRequests.set(27, {
      number: 27,
      state: 'closed',
      merged: true,
      mergedAt: '2026-12-03T18:01:00Z',
      url: 'https://github.com/Zartaroth/fivold-platform/pull/27',
    });

    const res = await runGithubSync(service, fakeGh);
    expect(res.transitionedToDone).toEqual(['FIV-0001']);
    expect(res.closedIssues).toEqual(['FIV-0001']);
    expect(res.warnings.some((w) => w.includes('FIV-0002') && w.includes('in-progress'))).toBe(
      true,
    );

    const t1 = await service.show('FIV-0001');
    expect(t1.frontmatter.status).toBe('done');
    expect(t1.frontmatter.history.at(-1)?.by).toBe('system');
    expect(t1.frontmatter.history.at(-1)?.to).toBe('done');

    const t2 = await service.show('FIV-0002');
    expect(t2.frontmatter.status).toBe('in-progress');

    const issue1 = fakeGh.issues.get(t1.frontmatter.github?.issue ?? -1);
    expect(issue1?.state).toBe('closed');
    expect(issue1?.stateReason).toBe('completed');

    expect((await service.check()).ok).toBe(true);
  });

  it('--dry-run planifica todas las acciones sin escribir ni en GitHub ni en el repositorio', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();

    await service.create({
      spec: READY_SPEC,
      title: 'Ticket en revisión',
      type: 'feature',
      size: 'S',
      phase: 0,
      area: ['tools'],
    });
    await service.move('FIV-0001', 'ready');
    await service.move('FIV-0001', 'planning');
    await service.plan('FIV-0001', '- [ ] T1 Preparar revisión');
    await service.move('FIV-0001', 'in-progress');
    await service.report('FIV-0001', 'Evidencia PR #99');
    await service.review('FIV-0001', 99);
    fakeGh.pullRequests.set(99, {
      number: 99,
      state: 'closed',
      merged: true,
      mergedAt: '2026-12-03T18:00:00Z',
      url: 'https://github.com/Zartaroth/fivold-platform/pull/99',
    });

    const headBefore = await git(path.join(mainDir, '.loomwork'), ['rev-parse', 'HEAD']);

    // Dry-run incluso antes de sync --init
    const dryBeforeInit = await runGithubSync(service, fakeGh, { dryRun: true });
    expect(dryBeforeInit.dryRun).toBe(true);
    expect(dryBeforeInit.projectInitialized).toBe(false);
    expect(dryBeforeInit.transitionedToDone).toEqual(['FIV-0001']);
    expect(dryBeforeInit.createdIssues).toEqual(['FIV-0001']);
    expect(dryBeforeInit.closedIssues).toEqual(['FIV-0001']);
    expect(dryBeforeInit.commitSha).toBeNull();
    expect(fakeGh.writeCallCount).toBe(0);
    expect(await git(path.join(mainDir, '.loomwork'), ['rev-parse', 'HEAD'])).toBe(headBefore);
    expect((await service.show('FIV-0001')).frontmatter.status).toBe('in-review');

    // Init + dry-run
    await runGithubSyncInit(service, fakeGh);
    fakeGh.resetWriteCount();
    const headAfterInit = await git(path.join(mainDir, '.loomwork'), ['rev-parse', 'HEAD']);

    const dryAfterInit = await runGithubSync(service, fakeGh, { dryRun: true });
    expect(dryAfterInit.projectInitialized).toBe(true);
    expect(dryAfterInit.createdIssues).toEqual(['FIV-0001']);
    expect(dryAfterInit.addedProjectItems).toEqual(['FIV-0001']);
    expect(dryAfterInit.savedTicketRefs).toEqual(['FIV-0001']);
    expect(fakeGh.writeCallCount).toBe(0);
    expect(await git(path.join(mainDir, '.loomwork'), ['rev-parse', 'HEAD'])).toBe(headAfterInit);
  });

  it('sync --init añade opciones de roles nuevos y sync elimina etiquetas agente:* obsoletas', async () => {
    const { mainDir, service } = await createInitializedRepo();
    const fakeGh = new FakeGitHubPort();
    await runGithubSyncInit(service, fakeGh);

    // Añadir rol personalizado `reviewer` al roster de loomwork.yaml y ejecutar sync --init
    const cfgPath = path.join(mainDir, '.loomwork', 'loomwork.yaml');
    const cfgRaw = await fs.readFile(cfgPath, 'utf8');
    await fs.writeFile(
      cfgPath,
      cfgRaw.replace(
        '  runner:\n    tool: manual\n',
        '  runner:\n    tool: manual\n  reviewer:\n    tool: claude\n    model: claude-sonnet-5-5\n',
      ),
      'utf8',
    );
    const reinit = await runGithubSyncInit(service, fakeGh);
    expect(reinit.updatedFields).toContain(PROJECT_FIELD_NAMES.agente);
    expect(reinit.createdLabels).toContain('role:reviewer');

    // Crear ticket con rol reviewer y simular issue existente con etiqueta heredada agente:agy
    await service.create({
      spec: READY_SPEC,
      title: 'Revisión de seguridad',
      type: 'chore',
      phase: 0,
      area: ['api'],
      role: 'reviewer',
    });
    const createdIssue = await fakeGh.createIssue('Zartaroth', 'fivold-platform', {
      title: '[FIV-0001] Revisión de seguridad',
      body: 'Viejo',
      labels: ['agente:agy', 'area:api', 'tipo:chore'],
      milestoneNumber: 1,
    });

    await runGithubSync(service, fakeGh);
    const syncedIssue = fakeGh.issues.get(createdIssue.number);
    expect(syncedIssue?.labels).toEqual(['area:api', 'role:reviewer', 'tipo:chore']);
    expect(syncedIssue?.labels).not.toContain('agente:agy');
  });
});
