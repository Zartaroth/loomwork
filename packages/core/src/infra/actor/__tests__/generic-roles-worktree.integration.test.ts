import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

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

function cleanCliEnv(overrides: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
    ...overrides,
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'ORCA_CLI_COMMAND',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
    'VITEST',
  ]) {
    delete env[key];
  }
  return { ...env, ...overrides };
}

async function runLw(
  args: string[],
  cwd: string,
  envOverrides: NodeJS.ProcessEnv = {},
): Promise<{ stdout: string; stderr: string }> {
  return execFileAsync(process.execPath, [LW_SCRIPT, ...args], {
    cwd,
    env: cleanCliEnv({ INIT_CWD: cwd, ...envOverrides }),
    encoding: 'utf8',
  });
}

async function runLwFail(
  args: string[],
  cwd: string,
  envOverrides: NodeJS.ProcessEnv = {},
): Promise<{ code: number | string; stderr: string; stdout: string }> {
  try {
    const res = await runLw(args, cwd, envOverrides);
    throw new Error(`Expected command to fail, succeeded with: ${res.stdout}`);
  } catch (error) {
    const err = error as { code?: number | string; stderr?: string; stdout?: string };
    return {
      code: err.code ?? 1,
      stderr: err.stderr ?? '',
      stdout: err.stdout ?? '',
    };
  }
}

async function createTempGitRepo(options: { rosterYaml?: string } = {}): Promise<{
  root: string;
  repoDir: string;
  loomworkDir: string;
}> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-roles-'));
  tempRoots.push(root);
  const repoDir = path.join(root, 'repo');
  await fs.mkdir(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init repo']);

  const initArgs = ['init', '--name', 'test-proj', '--prefix', 'LW', '--areas', 'core,docs'];
  if (options.rosterYaml) {
    const rosterFile = path.join(root, 'roster.yaml');
    await fs.writeFile(rosterFile, options.rosterYaml, 'utf8');
    initArgs.push('--roster', rosterFile);
  }
  await runLw(initArgs, repoDir);

  return { root, repoDir, loomworkDir: path.join(repoDir, '.loomwork') };
}

async function createSpecFile(dir: string, name: string, content: string): Promise<string> {
  const filePath = path.join(dir, name);
  await fs.writeFile(filePath, content, 'utf8');
  return filePath;
}

describe('LW-0008 generic roles and fail-closed identity (worktree)', () => {
  it('AC1: linked worktree identity and fail-closed permissions', async () => {
    const { root, repoDir, loomworkDir } = await createTempGitRepo();

    const specPath = await createSpecFile(root, 'spec-lw1.md', `${READY_SPEC}\n`);
    await runLw(
      [
        'create',
        '--title',
        'Size L ticket',
        '--type',
        'feature',
        '--area',
        'core',
        '--role',
        'builder',
        '--size',
        'L',
        '--spec-file',
        specPath,
      ],
      repoDir,
    );
    await runLw(['move', 'LW-0001', 'ready'], repoDir);

    const workerWt = path.join(root, 'wt-worker');
    await git(repoDir, ['worktree', 'add', workerWt, '-b', 'feature/lw-0001']);

    // Linked worktree with NO Orca/Loomwork env vars -> worker owning nothing.
    const unassignedWhoami = await runLw(['whoami', '--json'], workerWt);
    const unassignedJson = JSON.parse(unassignedWhoami.stdout) as {
      ok: boolean;
      actor: { role: string; tier: string | null; ownedTicketId: string | null; rule: string };
    };
    expect(unassignedJson.ok).toBe(true);
    expect(unassignedJson.actor.role).toBe('worker');
    expect(unassignedJson.actor.ownedTicketId).toBeNull();
    expect(unassignedJson.actor.rule).toBe('worktree');

    // LOOMWORK_ROLE=owner cannot raise identity inside a linked worktree.
    const escalatedWhoami = await runLw(['whoami', '--json'], workerWt, { LOOMWORK_ROLE: 'owner' });
    const escalatedJson = JSON.parse(escalatedWhoami.stdout) as {
      actor: { role: string; rule: string };
    };
    expect(escalatedJson.actor.role).toBe('worker');
    expect(escalatedJson.actor.rule).toBe('worktree');

    // Unassigned worker can read, cannot mutate (including propose).
    const readRes = await runLw(['show', 'LW-0001', '--json'], workerWt);
    expect(JSON.parse(readRes.stdout).ok).toBe(true);
    const failStartUnassigned = await runLwFail(['start', 'LW-0001'], workerWt);
    expect(failStartUnassigned.stderr).toMatch(/permiso|asignado|worker/i);
    const failProposeUnassigned = await runLwFail(
      ['propose', '--parent', 'LW-0001', '--type', 'bug', '--title', 'Sub'],
      workerWt,
    );
    expect(failProposeUnassigned.stderr).toMatch(/permiso|asignado|worker/i);

    // Owner assigns LW-0001 to workerWt via --worktree.
    await runLw(['assign', 'LW-0001', '--dispatch', 'ctx_w1', '--worktree', workerWt], repoDir);

    const assignedWhoami = await runLw(['whoami', '--json'], workerWt);
    const assignedJson = JSON.parse(assignedWhoami.stdout) as {
      actor: {
        role: string;
        tier: string | null;
        actor: string;
        ownedTicketId: string | null;
        rule: string;
      };
    };
    expect(assignedJson.actor.role).toBe('worker');
    expect(assignedJson.actor.tier).toBe('builder');
    expect(assignedJson.actor.actor).toBe('worker:builder');
    expect(assignedJson.actor.ownedTicketId).toBe('LW-0001');
    expect(assignedJson.actor.rule).toBe('worktree');

    // Assigned worker can start, plan, plan-submit (L -> plan-review), and propose from own ticket.
    await runLw(['start', 'LW-0001'], workerWt);
    const planFile = await createSpecFile(root, 'plan.md', '- [ ] T1 implement\n');
    await runLw(['plan', 'LW-0001', '--file', planFile], workerWt);
    await runLw(['plan-submit', 'LW-0001'], workerWt);
    await runLw(
      ['propose', '--parent', 'LW-0001', '--type', 'bug', '--title', 'Followup'],
      workerWt,
    );

    // Owner/orchestrator-only actions are refused for worker (even with LOOMWORK_ROLE=owner).
    const failPlanApprove = await runLwFail(['plan-approve', 'LW-0001'], workerWt, {
      LOOMWORK_ROLE: 'owner',
    });
    expect(failPlanApprove.stderr).toMatch(/permiso|worker|plan-approve/i);

    const failEpicCreate = await runLwFail(['epic', 'create', '--title', 'Epic One'], workerWt);
    expect(failEpicCreate.stderr).toMatch(/permiso|worker|epic/i);

    const failDiscard = await runLwFail(['discard', 'LW-0001', '--reason', 'nope'], workerWt);
    expect(failDiscard.stderr).toMatch(/permiso|worker|discard/i);

    const ticketRaw = await fs.readFile(path.join(loomworkDir, 'tickets/LW-0001.md'), 'utf8');
    expect(ticketRaw).toContain('by: worker:builder');
    expect(ticketRaw).not.toContain('by: titular');
  });
});
