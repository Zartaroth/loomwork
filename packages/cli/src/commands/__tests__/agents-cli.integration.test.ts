import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { isolatedCliEnv } from '../../__tests__/support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function makeTempRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-agents-cmd-'));
  tempDirs.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });
  await run(['init', '--prefix', 'LW', '--areas', 'core'], dir);
  return dir;
}

function cleanEnv(cwd: string): NodeJS.ProcessEnv {
  return isolatedCliEnv({ extra: { INIT_CWD: cwd } });
}

async function run(args: string[], cwd: string) {
  return execFileAsync(process.execPath, [BIN_PATH, ...args], {
    cwd,
    env: cleanEnv(cwd),
    encoding: 'utf8',
  });
}

interface Outcome {
  code: number;
  out: string;
}

async function exec(args: string[], cwd: string): Promise<Outcome> {
  try {
    const { stdout, stderr } = await run(args, cwd);
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

async function exists(file: string): Promise<boolean> {
  return fs.access(file).then(
    () => true,
    () => false,
  );
}

describe('AC4: loomwork agents sync and check', () => {
  it('AC4: check exits 0 right after sync, and a second sync leaves everything unchanged', async () => {
    const repo = await makeTempRepo();
    const sync = await exec(['agents', 'sync', '--tools', 'claude,cursor', '--json'], repo);
    expect(sync.code).toBe(0);
    const first = JSON.parse(sync.out) as { ok: boolean; created: string[] };
    expect(first.ok).toBe(true);
    expect(first.created).toContain('CLAUDE.md');
    expect(await exists(path.join(repo, '.claude/skills/loomwork-worker/SKILL.md'))).toBe(true);
    expect(await exists(path.join(repo, '.cursor/rules/loomwork-worker.mdc'))).toBe(true);
    expect((await exec(['agents', 'check', '--tools', 'claude,cursor'], repo)).code).toBe(0);
    const again = JSON.parse(
      (await exec(['agents', 'sync', '--tools', 'claude,cursor', '--json'], repo)).out,
    ) as { created: string[]; updated: string[]; removed: string[] };
    expect([again.created, again.updated, again.removed]).toEqual([[], [], []]);
  });

  it('AC4: check exits non-zero naming an edited, deleted or stale file', async () => {
    const repo = await makeTempRepo();
    await exec(['agents', 'sync', '--tools', 'claude,copilot'], repo);
    await fs.appendFile(path.join(repo, 'CLAUDE.md'), '\nhand edit\n');
    await fs.rm(path.join(repo, '.github/copilot-instructions.md'));
    const drift = await exec(['agents', 'check', '--tools', 'claude,copilot'], repo);
    expect(drift.code).not.toBe(0);
    expect(drift.out).toContain('CLAUDE.md');
    expect(drift.out).toContain('.github/copilot-instructions.md');
    const stale = await exec(['agents', 'check', '--tools', 'claude'], repo);
    expect(stale.code).not.toBe(0);
    expect(stale.out).toContain('.github/instructions/loomwork-worker.instructions.md');
    const json = JSON.parse(
      (await exec(['agents', 'check', '--tools', 'claude,copilot', '--json'], repo)).out,
    ) as {
      ok: boolean;
      drifted: string[];
      missing: string[];
    };
    expect(json.ok).toBe(false);
    expect(json.drifted).toContain('CLAUDE.md');
    expect(json.missing).toContain('.github/copilot-instructions.md');
  });

  it('AC4: sync removes stale generated files but never a file without the header', async () => {
    const repo = await makeTempRepo();
    await exec(['agents', 'sync', '--tools', 'claude,copilot'], repo);
    const mine = path.join(repo, '.github/instructions/mine.instructions.md');
    await fs.writeFile(mine, '# mine\n');
    const result = await exec(['agents', 'sync', '--tools', 'claude'], repo);
    expect(result.code).toBe(0);
    expect(await exists(path.join(repo, '.github/copilot-instructions.md'))).toBe(false);
    expect(await fs.readFile(mine, 'utf8')).toBe('# mine\n');
    expect((await exec(['agents', 'check', '--tools', 'claude'], repo)).code).toBe(0);
  });

  it('AC4: a header-less target is a conflict; --force overwrites it; --dry-run writes nothing', async () => {
    const repo = await makeTempRepo();
    await fs.writeFile(path.join(repo, 'CLAUDE.md'), '# hand written\n');
    const dry = await exec(['agents', 'sync', '--tools', 'claude', '--dry-run'], repo);
    expect(dry.out).toContain('CLAUDE.md');
    expect(await exists(path.join(repo, '.claude'))).toBe(false);
    const conflict = await exec(['agents', 'sync', '--tools', 'claude', '--json'], repo);
    expect((JSON.parse(conflict.out) as { conflicts: string[] }).conflicts).toEqual(['CLAUDE.md']);
    expect(await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8')).toBe('# hand written\n');
    expect((await exec(['agents', 'check', '--tools', 'claude'], repo)).code).not.toBe(0);
    const forced = await exec(['agents', 'sync', '--tools', 'claude', '--force', '--json'], repo);
    expect((JSON.parse(forced.out) as { overwritten: string[] }).overwritten).toEqual([
      'CLAUDE.md',
    ]);
    expect(await fs.readFile(path.join(repo, 'CLAUDE.md'), 'utf8')).toContain('@AGENTS.md');
  });
});

describe('AC3: tool selection in the CLI', () => {
  it('AC4: roster tools are the default, agents.tools adds extras, --tools overrides both', async () => {
    const repo = await makeTempRepo();
    await run(['config', 'set', 'roster.orchestrator.tool', '"claude"'], repo);
    const fromRoster = JSON.parse(
      (await exec(['agents', 'sync', '--dry-run', '--json'], repo)).out,
    ) as {
      tools: string[];
    };
    expect(fromRoster.tools).toEqual(['claude']);
    await run(['config', 'set', 'agents.tools', '["codex"]'], repo);
    const withExtra = JSON.parse(
      (await exec(['agents', 'sync', '--dry-run', '--json'], repo)).out,
    ) as {
      tools: string[];
    };
    expect(withExtra.tools).toEqual(['claude', 'codex']);
    const fromFlag = JSON.parse(
      (await exec(['agents', 'sync', '--dry-run', '--json', '--tools', 'cursor'], repo)).out,
    ) as { tools: string[] };
    expect(fromFlag.tools).toEqual(['cursor']);
  });

  it('AC3: an unknown tool is reported and skipped', async () => {
    const repo = await makeTempRepo();
    const result = await exec(['agents', 'sync', '--tools', 'emacs,codex', '--json'], repo);
    const parsed = JSON.parse(result.out) as { tools: string[]; unknown: string[] };
    expect(parsed.tools).toEqual(['codex']);
    expect(parsed.unknown).toEqual(['emacs']);
  });
});

describe('AC1: changing the tool of a role leaves it with instructions', () => {
  it('AC1: check fails naming the role and the tool, and sync creates the files', async () => {
    const repo = await makeTempRepo();
    await run(['config', 'set', 'agents.tools', '["claude"]'], repo);
    await exec(['agents', 'sync'], repo);
    expect((await exec(['agents', 'check'], repo)).code).toBe(0);

    await run(['config', 'set', 'roster.orchestrator', '{"tool":"cursor"}'], repo);

    const check = await exec(['agents', 'check'], repo);
    expect(check.code).not.toBe(0);
    expect(check.out).toContain('orchestrator');
    expect(check.out).toContain('cursor');
    expect(check.out).toContain('loomwork agents sync');
    const json = JSON.parse((await exec(['agents', 'check', '--json'], repo)).out) as {
      ok: boolean;
      rosterGaps: { role: string; tool: string }[];
    };
    expect(json.ok).toBe(false);
    expect(json.rosterGaps).toEqual([{ role: 'orchestrator', tool: 'cursor' }]);

    const sync = await exec(['agents', 'sync'], repo);
    expect(sync.code).toBe(0);
    expect(await exists(path.join(repo, '.cursor/rules/loomwork-worker.mdc'))).toBe(true);
    expect(await exists(path.join(repo, '.claude/skills/loomwork-worker/SKILL.md'))).toBe(true);
    expect((await exec(['agents', 'check'], repo)).code).toBe(0);
  });

  it('AC1: config set on the roster says to run agents sync when files are needed, and not otherwise', async () => {
    const repo = await makeTempRepo();
    await run(['config', 'set', 'agents.tools', '["claude"]'], repo);
    await exec(['agents', 'sync'], repo);

    const needed = await exec(['config', 'set', 'roster.orchestrator', '{"tool":"cursor"}'], repo);
    expect(needed.code).toBe(0);
    expect(needed.out).toContain('loomwork agents sync');
    expect(await exists(path.join(repo, '.cursor'))).toBe(false);

    await exec(['agents', 'sync'], repo);
    const notNeeded = await exec(['config', 'set', 'roster.orchestrator.model', '"x"'], repo);
    expect(notNeeded.out).not.toContain('loomwork agents sync');
  });
});

describe('AC2: config set refuses an unknown roster tool', () => {
  it('AC2: names the known tools plus manual, exits non-zero and commits nothing', async () => {
    const repo = await makeTempRepo();
    const log = () =>
      execFileAsync('git', ['rev-list', '--count', 'HEAD'], {
        cwd: path.join(repo, '.loomwork'),
      }).then((result) => result.stdout.trim());
    const before = await log();

    const result = await exec(
      ['config', 'set', 'roster.orchestrator', '{"tool":"noexiste"}'],
      repo,
    );

    expect(result.code).not.toBe(0);
    expect(result.out).toContain('noexiste');
    expect(result.out).toContain('cursor');
    expect(result.out).toContain('manual');
    expect(await log()).toBe(before);
  });
});

describe('AC3: an unknown roster tool already in the file', () => {
  it('AC3: still loads, and check warns about it without failing', async () => {
    const repo = await makeTempRepo();
    const file = path.join(repo, '.loomwork/loomwork.yaml');
    const yaml = await fs.readFile(file, 'utf8');
    await fs.writeFile(file, yaml.replace(/tool: \w+/, 'tool: noexiste'), 'utf8');
    await execFileAsync('git', ['commit', '-am', 'test: unknown tool'], {
      cwd: path.join(repo, '.loomwork'),
    });
    const check = await exec(['agents', 'check'], repo);
    expect(check.out).toContain('noexiste');
    const json = JSON.parse((await exec(['agents', 'check', '--json'], repo)).out) as {
      unknown: string[];
    };
    expect(json.unknown).toEqual(['noexiste']);
    expect((await exec(['config', 'get', 'project.name'], repo)).code).toBe(0);
  });
});
