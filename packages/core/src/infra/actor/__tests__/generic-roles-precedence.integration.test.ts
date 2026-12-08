import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseYaml, stringify as stringifyYaml } from 'yaml';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';
import {
  OrcaActorResolver,
  type OrcaCliPort,
  type OrcaWorkerDetail,
  type OrcaWorkerSummary,
} from '../actor.ts';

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

class FakeOrcaCli implements OrcaCliPort {
  private readonly workers: OrcaWorkerSummary[];
  private readonly details: Map<string, OrcaWorkerDetail>;

  constructor(workers: OrcaWorkerSummary[] = [], details: OrcaWorkerDetail[] = []) {
    this.workers = workers;
    this.details = new Map(details.map((d) => [d.dispatchId, d]));
  }

  isAvailable(): boolean {
    return true;
  }

  async listWorkers(): Promise<OrcaWorkerSummary[]> {
    return this.workers;
  }

  async showWorker(dispatchId: string): Promise<OrcaWorkerDetail | null> {
    return this.details.get(dispatchId) ?? null;
  }
}

describe('LW-0008 generic roles and identity precedence', () => {
  it('AC2: identity resolution precedence and whoami rule reporting', async () => {
    const { root, repoDir } = await createTempGitRepo();

    // Rule 2: Orca worker match beats LOOMWORK_ROLE=owner even from main checkout.
    const orca = new FakeOrcaCli([
      {
        dispatchId: 'ctx_solver_1',
        taskId: 'task_s1',
        state: 'ready',
        liveness: 'live',
        agent: 'claude/claude-sonnet-5-5',
        terminal: 'structworker_s1',
      },
    ]);
    const orcaWorkerResolver = new OrcaActorResolver({
      env: {
        ORCA_TERMINAL_HANDLE: 'structworker_s1',
        ORCA_AGENT_SESSION_ID: 'sess-s1',
        LOOMWORK_ROLE: 'owner',
      },
      orca,
    });
    const resolvedOrcaWorker = await orcaWorkerResolver.resolveActor([]);
    expect(resolvedOrcaWorker.role).toBe('worker');
    expect((resolvedOrcaWorker as unknown as { rule: string }).rule).toBe('orca-worker');

    // Rule 3: Manual LOOMWORK_ROLE=orchestrator in main checkout.
    const orchRes = await runLw(['whoami', '--json'], repoDir, { LOOMWORK_ROLE: 'orchestrator' });
    const orchJson = JSON.parse(orchRes.stdout) as {
      actor: { role: string; tier: string | null; actor: string; rule: string };
    };
    expect(orchJson.actor.role).toBe('orchestrator');
    expect(orchJson.actor.tier).toBeNull();
    expect(orchJson.actor.actor).toBe('orchestrator');
    expect(orchJson.actor.rule).toBe('env');

    const orchText = await runLw(['whoami'], repoDir, { LOOMWORK_ROLE: 'orchestrator' });
    expect(orchText.stdout).toContain('orchestrator');
    expect(orchText.stdout).toContain('env');

    // Rule 3: Manual LOOMWORK_ROLE=worker + LOOMWORK_TIER=solver in main checkout.
    const manualWorkerRes = await runLw(['whoami', '--json'], repoDir, {
      LOOMWORK_ROLE: 'worker',
      LOOMWORK_TIER: 'solver',
    });
    const manualWorkerJson = JSON.parse(manualWorkerRes.stdout) as {
      actor: { role: string; tier: string | null; actor: string; rule: string };
    };
    expect(manualWorkerJson.actor.role).toBe('worker');
    expect(manualWorkerJson.actor.tier).toBe('solver');
    expect(manualWorkerJson.actor.actor).toBe('worker:solver');
    expect(manualWorkerJson.actor.rule).toBe('env');

    // Rule 4: Orca session with no matching worker -> orchestrator.
    const orcaSessionRes = await runLw(['whoami', '--json'], repoDir, {
      ORCA_AGENT_SESSION_ID: 'sess-orch-99',
    });
    const orcaSessionJson = JSON.parse(orcaSessionRes.stdout) as {
      actor: { role: string; actor: string; rule: string };
    };
    expect(orcaSessionJson.actor.role).toBe('orchestrator');
    expect(orcaSessionJson.actor.actor).toBe('orchestrator');
    expect(orcaSessionJson.actor.rule).toBe('orca-session');

    const orcaSessionText = await runLw(['whoami'], repoDir, {
      ORCA_AGENT_SESSION_ID: 'sess-orch-99',
    });
    expect(orcaSessionText.stdout).toContain('orchestrator');
    expect(orcaSessionText.stdout).toContain('orca-session');

    // Rule 5: Main checkout with no Orca or Loomwork variables -> owner.
    const ownerRes = await runLw(['whoami', '--json'], repoDir);
    const ownerJson = JSON.parse(ownerRes.stdout) as {
      actor: { role: string; tier: string | null; ownedTicketId: string | null; rule: string };
    };
    expect(ownerJson.actor.role).toBe('owner');
    expect(ownerJson.actor.tier).toBeNull();
    expect(ownerJson.actor.ownedTicketId).toBeNull();
    expect(ownerJson.actor.rule).toBe('main-checkout');

    const ownerText = await runLw(['whoami'], repoDir);
    expect(ownerText.stdout).toContain('owner');
    expect(ownerText.stdout).toContain('main-checkout');

    // Rule 1 wins over Rule 3 (already tested in AC1, also verify text output mentions worktree).
    const wt = path.join(root, 'wt-rule1');
    await git(repoDir, ['worktree', 'add', wt, '-b', 'feature/wt-rule1']);
    const wtText = await runLw(['whoami'], wt);
    expect(wtText.stdout).toContain('worker');
    expect(wtText.stdout).toContain('worktree');
  });

  it('AC3: custom tier reviewer works without code changes', async () => {
    const customRoster = stringifyYaml({
      orchestrator: { tool: 'claude', model: 'claude-opus-5-5' },
      builder: { tool: 'antigravity', model: 'gemini-4-hydrogen-high' },
      solver: { tool: 'claude', model: 'claude-sonnet-5-5' },
      runner: { tool: 'claude', model: 'claude-haiku-5-5' },
      reviewer: { tool: 'claude', model: 'claude-sonnet-5-5', effort: 'high' },
    });
    const { root, repoDir, loomworkDir } = await createTempGitRepo({ rosterYaml: customRoster });

    // Create & edit with custom tier `reviewer`.
    const specPath = await createSpecFile(root, 'spec-rev.md', `${READY_SPEC}\n`);
    await runLw(
      [
        'create',
        '--title',
        'Security review',
        '--type',
        'chore',
        '--area',
        'core',
        '--role',
        'builder',
        '--spec-file',
        specPath,
      ],
      repoDir,
    );
    await runLw(['edit', 'LW-0001', '--role', 'reviewer'], repoDir);
    await runLw(['move', 'LW-0001', 'ready'], repoDir);

    // Reject unknown role not in roster.
    const badCreate = await runLwFail(
      ['create', '--title', 'Bad', '--type', 'chore', '--role', 'nonexistent-tier'],
      repoDir,
    );
    expect(badCreate.stderr).toMatch(/roster|rol|nonexistent-tier/i);

    // Manual mode with custom tier `reviewer`.
    const whoamiRev = await runLw(['whoami', '--json'], repoDir, {
      LOOMWORK_ROLE: 'worker',
      LOOMWORK_TIER: 'reviewer',
    });
    const whoamiJson = JSON.parse(whoamiRev.stdout) as {
      actor: { role: string; tier: string | null; actor: string };
    };
    expect(whoamiJson.actor.role).toBe('worker');
    expect(whoamiJson.actor.tier).toBe('reviewer');
    expect(whoamiJson.actor.actor).toBe('worker:reviewer');

    // Worktree workflow as custom tier `reviewer`.
    const wt = path.join(root, 'wt-reviewer');
    await git(repoDir, ['worktree', 'add', wt, '-b', 'feature/lw-0001-rev']);
    await runLw(['assign', 'LW-0001', '--dispatch', 'ctx_rev', '--worktree', wt], repoDir);
    await runLw(['start', 'LW-0001'], wt);
    await runLw(['log', 'LW-0001', '--text', 'Reviewer check started'], wt);

    const ticketRaw = await fs.readFile(path.join(loomworkDir, 'tickets/LW-0001.md'), 'utf8');
    expect(ticketRaw).toContain('role: reviewer');
    expect(ticketRaw).toContain('by: worker:reviewer');
    expect(ticketRaw).toContain('· worker:reviewer · Reviewer check started');

    // Check passes with custom tier.
    const checkOk = await runLw(['check'], repoDir);
    expect(checkOk.stdout).toMatch(/^OK:/);

    // Removing `reviewer` from roster makes `check` fail on LW-0001's missing role.
    const configPath = path.join(loomworkDir, 'loomwork.yaml');
    const cfg = parseYaml(await fs.readFile(configPath, 'utf8')) as {
      roster: Record<string, unknown>;
    };
    delete cfg.roster.reviewer;
    await fs.writeFile(configPath, stringifyYaml(cfg), 'utf8');

    const checkFail = await runLwFail(['check'], repoDir);
    expect(checkFail.stdout + checkFail.stderr).toMatch(/reviewer|roster/i);
  });
});
