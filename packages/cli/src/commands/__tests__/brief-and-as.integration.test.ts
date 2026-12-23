import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-brief-as-'));
  tempDirs.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  return dir;
}

function cleanEnv(cwd: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INIT_CWD: cwd,
    LOOMWORK_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'VITEST',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
  ]) {
    delete env[key];
  }
  return env;
}

function runBin(args: string[], cwd: string) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: cleanEnv(cwd),
    encoding: 'utf8',
  });
}

describe('AC3 & AC4: brief and as commands', () => {
  it('AC3: brief prints header, suggested branch, worker rules, Spec, Plan and Log, and --json returns the same fields', async () => {
    const repoDir = await makeTempRepo();
    await runBin(['init', '--prefix', 'LW', '--areas', 'core,cli'], repoDir);

    const specPath = path.join(repoDir, 'spec.md');
    await fs.writeFile(
      specPath,
      '### Objective\n\nAdd user login flow.\n\n### Context\n\nAuth module.\n\n### Scope\n\nCLI login.\n\n### Done when\n\n- [ ] AC1 — Login succeeds.\n',
      'utf8',
    );
    await runBin(
      [
        'create',
        '--title',
        'Add user login',
        '--type',
        'feature',
        '--size',
        'M',
        '--phase',
        '0',
        '--area',
        'cli',
        '--spec-file',
        specPath,
      ],
      repoDir,
    );
    await runBin(['move', 'LW-0001', 'ready'], repoDir);
    await runBin(['start', 'LW-0001'], repoDir);

    const planPath = path.join(repoDir, 'plan.md');
    await fs.writeFile(planPath, '- [ ] T1 red: AC1\n- [ ] T2 green: implement login\n', 'utf8');
    await runBin(['plan', 'LW-0001', '--file', planPath], repoDir);
    await runBin(['log', 'LW-0001', '--text', 'Started brief verification'], repoDir);

    const briefText = await runBin(['brief', 'LW-0001'], repoDir);
    expect(briefText.stdout).toContain('LW-0001: Add user login');
    expect(briefText.stdout).toContain('feature/add-user-login');
    expect(briefText.stdout).toContain('worktree');
    expect(briefText.stdout).toContain('red');
    expect(briefText.stdout).toContain('verify');
    expect(briefText.stdout).toContain('review');
    expect(briefText.stdout).toContain('Add user login flow.');
    expect(briefText.stdout).toContain('T1 red: AC1');
    expect(briefText.stdout).toContain('Started brief verification');

    const briefJsonRes = await runBin(['brief', 'LW-0001', '--json'], repoDir);
    const briefJson = JSON.parse(briefJsonRes.stdout) as {
      ok: boolean;
      brief: {
        header: { id: string; title: string };
        suggestedBranch: string;
        workerRules: string[];
        spec: string;
        plan: string;
        log: string;
      };
    };
    expect(briefJson.ok).toBe(true);
    expect(briefJson.brief.header.id).toBe('LW-0001');
    expect(briefJson.brief.suggestedBranch).toBe('feature/add-user-login');
    expect(briefJson.brief.workerRules.length).toBeGreaterThan(0);
    expect(briefJson.brief.spec).toContain('Add user login flow.');
    expect(briefJson.brief.plan).toContain('T1 red: AC1');
    expect(briefJson.brief.log).toContain('Started brief verification');
  }, 20_000);

  it('AC4: as orchestrator -- show acts as orchestrator from main checkout while as owner from linked worktree stays worker', async () => {
    const repoDir = await makeTempRepo();
    await runBin(['init', '--prefix', 'LW', '--areas', 'core,cli'], repoDir);
    await runBin(
      ['create', '--title', 'Manual mode ticket', '--type', 'feature', '--area', 'cli'],
      repoDir,
    );

    const asOrchWhoami = await runBin(['as', 'orchestrator', '--', 'whoami', '--json'], repoDir);
    const orchActor = JSON.parse(asOrchWhoami.stdout) as {
      actor: { role: string; rule: string };
    };
    expect(orchActor.actor.role).toBe('orchestrator');
    expect(orchActor.actor.rule).toBe('env');

    const asOrchShow = await runBin(
      ['as', 'orchestrator', '--', 'show', 'LW-0001', '--json'],
      repoDir,
    );
    const showJson = JSON.parse(asOrchShow.stdout) as {
      ok: boolean;
      ticket: { frontmatter: { id: string } };
    };
    expect(showJson.ok).toBe(true);
    expect(showJson.ticket.frontmatter.id).toBe('LW-0001');

    const wtDir = path.join(path.dirname(repoDir), 'wt-worker');
    await execFileAsync('git', ['worktree', 'add', '-b', 'feature/wt', wtDir, 'develop'], {
      cwd: repoDir,
    });

    const asOwnerInWt = await runBin(['as', 'owner', '--', 'whoami', '--json'], wtDir);
    const wtActor = JSON.parse(asOwnerInWt.stdout) as {
      actor: { role: string; rule: string };
    };
    expect(wtActor.actor.role).toBe('worker');
    expect(wtActor.actor.rule).toBe('worktree');

    let createExit = 0;
    try {
      await runBin(
        ['as', 'owner', '--', 'create', '--title', 'Should fail', '--type', 'chore', '--json'],
        wtDir,
      );
    } catch (error) {
      createExit = (error as { code?: number }).code ?? 1;
    }
    expect(createExit).toBe(1);
  }, 20_000);
});
