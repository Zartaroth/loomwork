import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BacklogService,
  readBacklogConfig,
  writeBacklogConfig,
  type ActorContext,
} from '@loomwork/core';
import { READY_SPEC } from '../../../../core/src/test-support/ready-spec.ts';
import { runCli } from '../../main.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', args, { cwd, encoding: 'utf8' });
  return stdout.trim();
}

const ORCH: ActorContext = {
  role: 'orchestrator',
  tier: null,
  actor: 'orchestrator',
  ownedTicketId: null,
  rule: 'env',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

async function captureCli(
  argv: string[],
  serviceFactory: () => BacklogService,
): Promise<{ stdout: string; stderr: string; exitCode: number | undefined }> {
  let stdout = '';
  let stderr = '';
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  const prevExitCode = process.exitCode;
  process.exitCode = undefined;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    stdout += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stdout.write;
  process.stderr.write = ((chunk: string | Uint8Array) => {
    stderr += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8');
    return true;
  }) as typeof process.stderr.write;

  try {
    await runCli(['node', 'lw', ...argv], { serviceFactory, onAfterWrite: () => {} });
    return {
      stdout,
      stderr,
      exitCode: typeof process.exitCode === 'number' ? process.exitCode : undefined,
    };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
    process.exitCode = prevExitCode;
  }
}

async function setupCriticalRepo(): Promise<{ repoDir: string; orch: BacklogService }> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-critical-cli-'));
  tempRoots.push(repoDir);
  await git(repoDir, ['init', '-b', 'develop']);
  await git(repoDir, ['config', 'user.name', 'Test User']);
  await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
  await git(repoDir, ['add', 'README.md']);
  await git(repoDir, ['commit', '-m', 'chore: init']);

  const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
  await orch.init({ name: 'crit-test', prefix: 'LW', areas: ['core', 'security'] });
  const backlogDir = path.join(repoDir, '.loomwork');
  const config = await readBacklogConfig(backlogDir);
  config.tdd = { baseBranch: 'develop', criticalAreas: ['security'] };
  await writeBacklogConfig(backlogDir, config);
  await git(backlogDir, ['add', 'loomwork.yaml']);
  await git(backlogDir, ['commit', '-m', 'chore: configure criticalAreas']);
  return { repoDir, orch };
}

describe('CLI critical marks and --critical flags (LW-0025)', () => {
  it('show, dor, create --critical, and edit --critical handle critical tickets and --help lists mutation-import under Tests', async () => {
    const { repoDir, orch } = await setupCriticalRepo();
    const factory = () =>
      new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });

    const byArea = (
      await orch.create({
        title: 'Area critical',
        type: 'feature',
        area: ['security'],
        spec: READY_SPEC,
      })
    ).ticket.frontmatter.id;

    const createForced = await captureCli(
      [
        'create',
        '--title',
        'Core forced true',
        '--type',
        'feature',
        '--area',
        'core',
        '--critical',
        'true',
        '--json',
      ],
      factory,
    );
    const forcedTrue = JSON.parse(createForced.stdout).ticket.frontmatter.id as string;

    const createOverrideFalse = await captureCli(
      [
        'create',
        '--title',
        'Area overridden false',
        '--type',
        'feature',
        '--area',
        'security',
        '--critical',
        'false',
        '--json',
      ],
      factory,
    );
    const overriddenFalse = JSON.parse(createOverrideFalse.stdout).ticket.frontmatter.id as string;

    const showArea = await captureCli(['show', byArea], factory);
    expect(showArea.stdout).toMatch(/critical/i);
    const showAreaJson = await captureCli(['show', byArea, '--json'], factory);
    expect(JSON.parse(showAreaJson.stdout).critical).toBe(true);

    const dorArea = await captureCli(['dor', byArea], factory);
    expect(dorArea.stdout).toMatch(/critical/i);
    const dorAreaJson = await captureCli(['dor', byArea, '--json'], factory);
    expect(JSON.parse(dorAreaJson.stdout).dor.critical).toBe(true);

    const showOverrideFalse = await captureCli(['show', overriddenFalse, '--json'], factory);
    expect(JSON.parse(showOverrideFalse.stdout).critical).toBe(false);
    const dorOverrideFalse = await captureCli(['dor', overriddenFalse, '--json'], factory);
    expect(JSON.parse(dorOverrideFalse.stdout).dor.critical).toBe(false);

    const showForcedTrue = await captureCli(['show', forcedTrue, '--json'], factory);
    expect(JSON.parse(showForcedTrue.stdout).critical).toBe(true);
    const dorForcedTrue = await captureCli(['dor', forcedTrue, '--json'], factory);
    expect(JSON.parse(dorForcedTrue.stdout).dor.critical).toBe(true);

    await captureCli(['edit', forcedTrue, '--critical', 'null'], factory);
    const afterReset = await captureCli(['show', forcedTrue, '--json'], factory);
    expect(JSON.parse(afterReset.stdout).critical).toBe(false);

    const helpRes = await execFileAsync(
      process.execPath,
      [path.resolve(import.meta.dirname, '../../../dist/loomwork.mjs'), '--help'],
      { encoding: 'utf8' },
    );
    const testsSection = helpRes.stdout.split('Tests:')[1]?.split('Epics:')[0] ?? '';
    expect(testsSection).toContain('mutation-import');
  });
});
