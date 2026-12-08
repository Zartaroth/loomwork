import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogError, BacklogService, type ActorContext, type TicketId } from '../../../index.ts';
import { readBacklogConfig, writeBacklogConfig } from '../../../infra/index.ts';

const execFileAsync = promisify(execFile);
const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../..');
const LW_SCRIPT = path.join(ROOT_DIR, 'scripts/lw.mjs');
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

function actor(role: ActorContext['role'], name: ActorContext['actor']): ActorContext {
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

const OWNER = actor('owner', 'owner');
const ORCH = actor('orchestrator', 'orchestrator');

const READY_SPEC = [
  '### Objective',
  'Do the thing.',
  '',
  '### Context',
  'Read the SDD.',
  '',
  '### Scope',
  'Only core.',
  '',
  '### Done when',
  '- [ ] AC1 — It works.',
].join('\n');

const BUG_SPEC_WITHOUT_TEST = READY_SPEC;
const BUG_SPEC_WITH_TEST = `${READY_SPEC}\n- [ ] AC2 — A regression test reproduces the bug.`;

async function setup(): Promise<{ repoDir: string; backlogDir: string; orch: BacklogService }> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-dor-wip-'));
  tempRoots.push(root);
  await git(root, ['init', '-b', 'develop']);
  await git(root, ['config', 'user.name', 'Test User']);
  await git(root, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(root, 'README.md'), '# Test\n', 'utf8');
  await git(root, ['add', 'README.md']);
  await git(root, ['commit', '-m', 'chore: init']);
  const orch = new BacklogService({ cwd: root, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'dor-test', prefix: 'LW', areas: ['core', 'docs'] });
  return { repoDir: root, backlogDir: path.join(root, '.loomwork'), orch };
}

async function patchConfig(
  backlogDir: string,
  patch: (config: Record<string, unknown>) => void,
): Promise<void> {
  const config = (await readBacklogConfig(backlogDir)) as unknown as Record<string, unknown>;
  patch(config);
  await writeBacklogConfig(backlogDir, config as never);
}

async function expectBacklogError(promise: Promise<unknown>): Promise<BacklogError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(BacklogError);
    return error as BacklogError;
  }
  throw new Error('Expected a BacklogError');
}

function failedRuleIds(error: BacklogError): string[] {
  const rules = (error.details?.rules ?? []) as Array<{ id: string; ok: boolean }>;
  return rules.filter((r) => !r.ok).map((r) => r.id);
}

async function createReady(orch: BacklogService, title: string): Promise<TicketId> {
  const { ticket } = await orch.create({ title, type: 'feature', spec: READY_SPEC, size: 'S' });
  await orch.move(ticket.frontmatter.id, 'ready');
  return ticket.frontmatter.id;
}

async function runLw(args: string[], cwd: string): Promise<{ stdout: string; stderr: string }> {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    INIT_CWD: cwd,
    LOOMWORK_ROLE: 'orchestrator',
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'ORCA_CLI_COMMAND',
    'LOOMWORK_TIER',
    'VITEST',
  ]) {
    delete env[key];
  }
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], { cwd, env, encoding: 'utf8' });
}

describe('LW-0007 Definition of Ready and WIP limits', () => {
  it('AC1: refuses move to ready listing every failing rule, then moves once fixed', async () => {
    const { backlogDir, orch } = await setup();
    const { ticket: dep } = await orch.create({ title: 'Dep', type: 'feature', spec: READY_SPEC });
    const { ticket } = await orch.create({
      title: 'Bad',
      type: 'feature',
      role: 'solver',
      size: 'XL',
      deps: [dep.frontmatter.id],
      spec: '### Objective\nX\n\n### Done when\n- [ ] It works.\n- [ ] Red commit first; checks green.\n',
    });
    const id = ticket.frontmatter.id;
    await patchConfig(backlogDir, (config) => {
      const roster = { ...(config.roster as Record<string, unknown>) };
      delete roster.solver;
      config.roster = roster;
    });

    const error = await expectBacklogError(orch.move(id, 'ready'));
    expect(error.code).toBe('DOR_FAILED');
    expect(failedRuleIds(error)).toEqual(['sections', 'acceptance-ids', 'size', 'deps', 'role']);
    expect(error.message).toMatch(/split/i);
    expect((await orch.show(id)).frontmatter.status).toBe('backlog');

    await patchConfig(backlogDir, (config) => {
      config.roster = { ...(config.roster as Record<string, unknown>), solver: { tool: 'manual' } };
    });
    await orch.edit(id, { size: 'M', deps: [], spec: READY_SPEC });
    await orch.move(id, 'ready');
    expect((await orch.show(id)).frontmatter.status).toBe('ready');
  });

  it('AC2: a bug needs a regression test in Done when, unless the rule is switched off', async () => {
    const { backlogDir, orch } = await setup();
    const { ticket } = await orch.create({
      title: 'Bug',
      type: 'bug',
      spec: BUG_SPEC_WITHOUT_TEST,
    });
    const id = ticket.frontmatter.id;

    const error = await expectBacklogError(orch.move(id, 'ready'));
    expect(error.code).toBe('DOR_FAILED');
    expect(failedRuleIds(error)).toEqual(['bug-regression-test']);

    await orch.edit(id, { spec: BUG_SPEC_WITH_TEST });
    await orch.move(id, 'ready');
    expect((await orch.show(id)).frontmatter.status).toBe('ready');

    const { ticket: other } = await orch.create({
      title: 'Bug 2',
      type: 'bug',
      spec: BUG_SPEC_WITHOUT_TEST,
    });
    await patchConfig(backlogDir, (config) => {
      config.dor = { bugNeedsRegressionTest: false };
    });
    await orch.move(other.frontmatter.id, 'ready');
    expect((await orch.show(other.frontmatter.id)).frontmatter.status).toBe('ready');
  });

  it('AC3: total and per-actor WIP limits refuse start, and the Owner can force', async () => {
    const { repoDir, backlogDir, orch } = await setup();
    await patchConfig(backlogDir, (config) => {
      config.wip = { maxActive: 2, maxActivePerActor: 5 };
    });
    const a = await createReady(orch, 'A');
    const b = await createReady(orch, 'B');
    const c = await createReady(orch, 'C');
    await orch.start(a);
    await orch.start(b);

    const totalError = await expectBacklogError(orch.start(c));
    expect(totalError.code).toBe('WIP_LIMIT');
    expect(totalError.message).toContain(a);
    expect(totalError.message).toContain(b);

    const orchForce = await expectBacklogError(orch.start(c, { force: true }));
    expect(orchForce.code).toBe('PERMISSION_DENIED');

    const owner = new BacklogService({ cwd: repoDir, actorOverride: OWNER, disablePush: true });
    await owner.start(c, { force: true });
    const forced = (await owner.show(c)).frontmatter;
    expect(forced.status).toBe('planning');
    const last = forced.history.at(-1);
    expect(last?.forced).toBe(true);
    expect(last?.by).toBe('owner');

    // Per-actor: assignee dispatch ctx_one holds two active tickets.
    await patchConfig(backlogDir, (config) => {
      config.wip = { maxActive: 50, maxActivePerActor: 2 };
    });
    const d = await createReady(orch, 'D');
    const e = await createReady(orch, 'E');
    const f = await createReady(orch, 'F');
    const g = await createReady(orch, 'G');
    for (const id of [d, e, f]) {
      await orch.assign(id, 'ctx_one', null, null);
    }
    await orch.assign(g, 'ctx_two', null, null);
    await orch.start(d);
    await orch.start(e);
    const actorError = await expectBacklogError(orch.start(f));
    expect(actorError.code).toBe('WIP_LIMIT');
    expect(actorError.message).toContain(d);
    expect(actorError.message).toContain(e);
    await orch.start(g);
    expect((await orch.show(g)).frontmatter.status).toBe('planning');
  });

  it('AC4: dor <id> prints the checklist and check warns without erroring', async () => {
    const { repoDir, backlogDir, orch } = await setup();
    const { ticket } = await orch.create({
      title: 'Thin',
      type: 'feature',
      spec: '### Objective\nX',
    });
    const id = ticket.frontmatter.id;

    const report = await orch.dor(id);
    expect(report.ready).toBe(false);
    expect(report.rules.find((r) => r.id === 'sections')?.ok).toBe(false);

    const json = JSON.parse((await runLw(['dor', id, '--json'], repoDir)).stdout) as {
      ok: boolean;
      dor: { ready: boolean; rules: Array<{ id: string; ok: boolean }> };
    };
    expect(json.ok).toBe(true);
    expect(json.dor.ready).toBe(false);
    expect(json.dor.rules.map((r) => r.id)).toContain('sections');
    const text = (await runLw(['dor', id], repoDir)).stdout;
    expect(text).toContain(id);
    expect(text).toMatch(/sections/i);

    // A ready ticket that fails the DoR (config tightened afterwards) and WIP over limit.
    const a = await createReady(orch, 'A');
    const b = await createReady(orch, 'B');
    const c = await createReady(orch, 'C');
    await orch.start(a);
    await orch.start(b);
    await patchConfig(backlogDir, (config) => {
      config.dor = { requiredSections: ['objective', 'context', 'scope', 'done-when', 'risks'] };
      config.wip = { maxActive: 1 };
    });

    const check = await orch.check();
    expect(check.ok).toBe(true);
    const codes = check.warnings.map((w) => w.code);
    expect(codes).toContain('DOR_NOT_MET');
    expect(codes).toContain('WIP_OVER_LIMIT');
    expect(check.warnings.find((w) => w.code === 'DOR_NOT_MET')?.ticketId).toBe(c);

    const { stdout } = await runLw(['check'], repoDir);
    expect(stdout).toMatch(/DOR_NOT_MET|Definition of Ready/i);
  });
});
