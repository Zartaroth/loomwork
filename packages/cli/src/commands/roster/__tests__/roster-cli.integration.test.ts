import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { writeExecutable } from '@loomwork/config/test-env';
import { isolatedCliEnv } from '../../../__tests__/support/isolated-env.ts';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

/** An isolated env whose PATH also holds a fake program for each of `installed`. */
function envWith(cwd: string, installed: readonly string[]): NodeJS.ProcessEnv {
  const env = isolatedCliEnv({ extra: { INIT_CWD: cwd } });
  for (const binary of installed) {
    writeExecutable(path.join(env.PATH ?? '', binary), '#!/bin/sh\nexit 0\n');
  }
  return env;
}

interface Outcome {
  code: number;
  out: string;
}

async function lw(
  args: string[],
  cwd: string,
  installed: readonly string[] = [],
): Promise<Outcome> {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [BIN_PATH, ...args], {
      cwd,
      env: envWith(cwd, installed),
      encoding: 'utf8',
    });
    return { code: 0, out: `${stdout}${stderr}` };
  } catch (error) {
    const failed = error as { code?: number; stdout?: string; stderr?: string };
    return { code: failed.code ?? 1, out: `${failed.stdout ?? ''}${failed.stderr ?? ''}` };
  }
}

async function makeRepo(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-roster-cmd-'));
  tempDirs.push(root);
  const dir = path.join(root, 'repo');
  await fs.mkdir(dir);
  const git = (args: string[]) => execFileAsync('git', args, { cwd: dir });
  await git(['init', '-b', 'develop']);
  await git(['config', 'user.name', 'Test User']);
  await git(['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(dir, 'README.md'), '# Repo\n', 'utf8');
  await git(['add', 'README.md']);
  await git(['commit', '-m', 'chore: init']);
  await lw(['init', '--prefix', 'LW', '--areas', 'core'], dir);
  return dir;
}

async function rosterEntry(repo: string, role: string): Promise<Record<string, unknown>> {
  const result = await lw(['config', 'get', `roster.${role}`, '--json'], repo);
  return (JSON.parse(result.out) as { value: Record<string, unknown> }).value;
}

function configYaml(repo: string): Promise<string> {
  return fs.readFile(path.join(repo, '.loomwork/loomwork.yaml'), 'utf8');
}

async function backlogCommits(repo: string): Promise<number> {
  const { stdout } = await execFileAsync('git', ['rev-list', '--count', 'HEAD'], {
    cwd: path.join(repo, '.loomwork'),
  });
  return Number(stdout.trim());
}

describe('AC1: roster set changes the tool and regenerates the instructions', () => {
  it('AC1: a new brand drops the model of the old one, writes the files and agents check passes', async () => {
    const repo = await makeRepo();
    const first = await lw(
      [
        'roster',
        'set',
        'builder',
        'antigravity',
        '--model',
        'gemini-4-hydrogen-high',
        '--effort',
        'high',
      ],
      repo,
    );
    expect(first.code).toBe(0);
    expect(await rosterEntry(repo, 'builder')).toEqual({
      tool: 'antigravity',
      model: 'gemini-4-hydrogen-high',
      effort: 'high',
    });

    const result = await lw(['roster', 'set', 'builder', 'codex', '--json'], repo, ['codex']);
    expect(result.code).toBe(0);
    const json = JSON.parse(result.out) as {
      ok: boolean;
      role: string;
      entry: Record<string, unknown>;
      warnings: string[];
      files: { created: string[]; updated: string[]; removed: string[]; unchanged: string[] };
    };
    expect(json.ok).toBe(true);
    expect(json.entry).toEqual({ tool: 'codex' });
    expect(json.warnings).toEqual([]);
    // The previous brand's own file goes; the files codex shares with antigravity stay.
    expect(json.files.removed).toContain('GEMINI.md');
    expect(json.files.unchanged).toContain('AGENTS.md');

    expect(await rosterEntry(repo, 'builder')).toEqual({ tool: 'codex' });
    expect(await configYaml(repo)).not.toContain('gemini-4-hydrogen-high');
    await fs.access(path.join(repo, '.agents/skills/loomwork-worker/SKILL.md'));
    expect((await lw(['agents', 'check'], repo)).code).toBe(0);
  });

  it('AC1: the same tool keeps model and effort unless they are given', async () => {
    const repo = await makeRepo();
    await lw(
      ['roster', 'set', 'solver', 'codex', '--model', 'gpt-5.5', '--effort', 'medium'],
      repo,
      ['codex'],
    );
    await lw(['roster', 'set', 'solver', 'codex', '--effort', 'high'], repo, ['codex']);
    expect(await rosterEntry(repo, 'solver')).toEqual({
      tool: 'codex',
      model: 'gpt-5.5',
      effort: 'high',
    });
  });

  it('AC1: roster show prints every role with its tool, model and effort', async () => {
    const repo = await makeRepo();
    await lw(['roster', 'set', 'runner', 'codex', '--model', 'gpt-5.5-mini'], repo, ['codex']);
    const shown = await lw(['roster', 'show', '--json'], repo);
    expect(shown.code).toBe(0);
    const json = JSON.parse(shown.out) as { roster: Record<string, Record<string, unknown>> };
    expect(Object.keys(json.roster)).toEqual(['orchestrator', 'builder', 'solver', 'runner']);
    expect(json.roster.runner).toEqual({ tool: 'codex', model: 'gpt-5.5-mini' });
    const text = await lw(['roster', 'show'], repo);
    expect(text.out).toMatch(/runner\s+codex\s+gpt-5\.5-mini/);
  });

  it('refuses the orchestrator role and points to handover, without writing', async () => {
    const repo = await makeRepo();
    const before = await configYaml(repo);
    const result = await lw(['roster', 'set', 'orchestrator', 'codex'], repo, ['codex']);
    expect(result.code).toBe(1);
    expect(result.out).toContain('loomwork handover');
    expect(await configYaml(repo)).toBe(before);
  });
});

describe('AC2: unknown and missing tools', () => {
  it('AC2: an unknown tool is refused and nothing is written', async () => {
    const repo = await makeRepo();
    const before = await configYaml(repo);
    const commits = await backlogCommits(repo);
    const result = await lw(['roster', 'set', 'builder', 'nosuchtool'], repo);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/unknown tool "nosuchtool"/i);
    expect(await configYaml(repo)).toBe(before);
    expect(await backlogCommits(repo)).toBe(commits);
    await expect(fs.access(path.join(repo, 'AGENTS.md'))).rejects.toThrow();
  });

  it('AC2: a role that is not in the roster is refused', async () => {
    const repo = await makeRepo();
    const result = await lw(['roster', 'set', 'wizard', 'codex'], repo, ['codex']);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/wizard/);
  });

  it('AC2: a known tool that is not installed warns and still applies', async () => {
    const repo = await makeRepo();
    const result = await lw(['roster', 'set', 'builder', 'cursor', '--json'], repo);
    expect(result.code).toBe(0);
    const json = JSON.parse(result.out) as { warnings: string[] };
    expect(json.warnings.join(' ')).toMatch(/cursor.*not installed/i);
    expect(await rosterEntry(repo, 'builder')).toEqual({ tool: 'cursor' });
    const text = await lw(['roster', 'set', 'runner', 'cursor'], repo);
    expect(text.out).toMatch(/not installed/i);
  });
});

describe('fallback lists', () => {
  it('says how to go back to the replaced AI, with its model', async () => {
    const repo = await makeRepo();
    await lw(['roster', 'set', 'solver', 'claude', '--model', 'claude-sonnet-5-6'], repo, [
      'claude',
    ]);
    await lw(
      ['config', 'set', 'roster.solver.fallback', '[{"tool":"codex","model":"gpt-5.5"}]'],
      repo,
    );
    const used = await lw(['roster', 'fallback', 'solver', '--use'], repo, ['codex']);
    expect(used.code).toBe(0);
    expect(used.out).toContain('loomwork roster set solver claude --model claude-sonnet-5-6');
    expect((await rosterEntry(repo, 'solver')).fallback).toEqual([
      { tool: 'claude', model: 'claude-sonnet-5-6' },
    ]);
  });

  it('refuses an unknown tool in every key that can write a fallback list', async () => {
    const repo = await makeRepo();
    const before = await configYaml(repo);
    const bad = [
      ['roster.builder.fallback', '[{"tool":"zzz"}]'],
      ['roster.builder', '{"tool":"codex","fallback":[{"tool":"zzz"}]}'],
      [
        'roster',
        '{"orchestrator":{"tool":"manual"},"builder":{"tool":"codex","fallback":[{"tool":"zzz"}]}}',
      ],
    ];
    for (const [key, value] of bad) {
      const result = await lw(['config', 'set', key ?? '', value ?? ''], repo);
      expect(result.code, key).toBe(1);
      expect(result.out, key).toMatch(/unknown tool "zzz"/i);
    }
    expect(await configYaml(repo)).toBe(before);
    expect(
      (await lw(['config', 'set', 'roster.builder.fallback', '[{"tool":"codex"}]'], repo)).code,
    ).toBe(0);
  });

  it('suggests a command that keeps the model when a role has no list', async () => {
    const repo = await makeRepo();
    const result = await lw(['roster', 'fallback', 'solver'], repo);
    expect(result.out).toContain(`config set roster.solver.fallback '[{"tool":"<tool>"}]'`);
  });
});

describe('AC3: fallback and permissions', () => {
  const fallbackEntry = JSON.stringify({
    tool: 'antigravity',
    fallback: [{ tool: 'cursor' }, { tool: 'codex', model: 'gpt-5.5', effort: 'high' }],
  });

  it('AC3: proposes the first installed substitute and applies it only with --use', async () => {
    const repo = await makeRepo();
    expect((await lw(['config', 'set', 'roster.builder', fallbackEntry], repo)).code).toBe(0);
    const before = await configYaml(repo);

    const proposal = await lw(['roster', 'fallback', 'builder', '--json'], repo, ['codex']);
    expect(proposal.code).toBe(0);
    const json = JSON.parse(proposal.out) as {
      proposed: { tool: string; model?: string; effort?: string } | null;
      applied: boolean;
    };
    expect(json.proposed).toEqual({ tool: 'codex', model: 'gpt-5.5', effort: 'high' });
    expect(json.applied).toBe(false);
    expect(await configYaml(repo)).toBe(before);

    const used = await lw(['roster', 'fallback', 'builder', '--use', '--json'], repo, ['codex']);
    expect(used.code).toBe(0);
    expect((JSON.parse(used.out) as { applied: boolean }).applied).toBe(true);
    // codex takes over; cursor was skipped and keeps its place; the replaced AI goes last.
    expect(await rosterEntry(repo, 'builder')).toEqual({
      tool: 'codex',
      model: 'gpt-5.5',
      effort: 'high',
      fallback: [{ tool: 'cursor' }, { tool: 'antigravity' }],
    });
    expect((await lw(['agents', 'check'], repo)).code).toBe(0);
  });

  it('AC3: with no installed substitute nothing is proposed and --use changes nothing', async () => {
    const repo = await makeRepo();
    await lw(['config', 'set', 'roster.builder', fallbackEntry], repo);
    const before = await configYaml(repo);
    const none = await lw(['roster', 'fallback', 'builder', '--use', '--json'], repo);
    expect(none.code).toBe(1);
    expect(none.out).toMatch(/no installed substitute|not installed/i);
    expect(await configYaml(repo)).toBe(before);
  });

  it('AC3: a role without a fallback list says so', async () => {
    const repo = await makeRepo();
    const result = await lw(['roster', 'fallback', 'solver'], repo, ['codex']);
    expect(result.code).toBe(1);
    expect(result.out).toMatch(/no fallback/i);
  });

  it('AC3: a worker cannot run show, set or fallback', async () => {
    const repo = await makeRepo();
    await lw(['config', 'set', 'roster.builder', fallbackEntry], repo);
    const before = await configYaml(repo);
    const worktree = path.join(path.dirname(repo), 'wt-worker');
    await execFileAsync('git', ['worktree', 'add', '-b', 'feature/wt', worktree, 'develop'], {
      cwd: repo,
    });
    for (const args of [
      ['roster', 'show', '--json'],
      ['roster', 'set', 'builder', 'codex', '--json'],
      ['roster', 'fallback', 'builder', '--use', '--json'],
    ]) {
      const result = await lw(args, worktree, ['codex']);
      expect(result.code, args.join(' ')).toBe(1);
      expect(result.out, args.join(' ')).toContain('PERMISSION_DENIED');
    }
    expect(await configYaml(repo)).toBe(before);
  });
});
