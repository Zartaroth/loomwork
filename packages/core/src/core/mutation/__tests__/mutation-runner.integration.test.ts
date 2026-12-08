import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BacklogService, type ActorContext } from '../../../index.ts';
import { READY_SPEC } from '../../../test-support/ready-spec.ts';

const execFileAsync = promisify(execFile);
const tempRoots: string[] = [];

const CORE_PKG_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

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
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'test',
};

describe('stryker mutation script integration (AC4)', () => {
  it('AC4: mutation script runs Stryker on a tiny fixture module and produces JSON accepted by mutation-import', async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-stryker-fixture-'));
    tempRoots.push(tmpDir);

    const repoDir = path.join(tmpDir, 'repo');
    await fs.mkdir(repoDir, { recursive: true });
    await git(repoDir, ['init', '-b', 'develop']);
    await git(repoDir, ['config', 'user.name', 'Test User']);
    await git(repoDir, ['config', 'user.email', 'test@loomwork.local']);
    await fs.writeFile(path.join(repoDir, 'README.md'), '# Test\n', 'utf8');
    await git(repoDir, ['add', 'README.md']);
    await git(repoDir, ['commit', '-m', 'chore: init']);

    const orch = new BacklogService({ cwd: repoDir, actorOverride: ORCH, disablePush: true });
    await orch.init({ name: 'mut-run', prefix: 'LW', areas: ['core'] });
    const parent = (
      await orch.create({ title: 'Run Stryker', type: 'chore', role: 'runner', spec: READY_SPEC })
    ).ticket.frontmatter.id;

    // Tiny fixture module with multiple mutants that weak assertions leave surviving
    const modulePath = path.join(tmpDir, 'calc.mjs');
    const testPath = path.join(tmpDir, 'calc.test.mjs');
    const vitestConfigPath = path.join(tmpDir, 'vitest.config.mjs');
    const reportPath = path.join(tmpDir, 'mutation-report.json');
    const strykerConfigPath = path.join(tmpDir, 'stryker.config.json');

    await fs.writeFile(
      modulePath,
      [
        'export function evaluate(a, b) {',
        '  const sum = a + b;',
        '  const diff = a - b;',
        '  if (sum > 10 && diff > 0) {',
        '    return sum + 1;',
        '  }',
        '  return diff;',
        '}',
      ].join('\n'),
      'utf8',
    );
    await fs.writeFile(
      testPath,
      [
        "import { describe, expect, it } from 'vitest';",
        "import { evaluate } from './calc.mjs';",
        "describe('calc', () => {",
        "  it('returns a number', () => {",
        '    expect(typeof evaluate(1, 1)).toBe("number");',
        '  });',
        '});',
      ].join('\n'),
      'utf8',
    );
    await fs.writeFile(
      vitestConfigPath,
      `export default { test: { include: [${JSON.stringify(testPath)}] } };\n`,
      'utf8',
    );
    await fs.writeFile(
      strykerConfigPath,
      JSON.stringify(
        {
          testRunner: 'vitest',
          vitest: { configFile: vitestConfigPath },
          mutate: [modulePath],
          reporters: ['json'],
          jsonReporter: { fileName: reportPath },
          tempDirName: path.join(tmpDir, '.stryker-tmp'),
          concurrency: 1,
        },
        null,
        2,
      ),
      'utf8',
    );

    await execFileAsync('pnpm', ['run', 'mutation', '--', strykerConfigPath], {
      cwd: CORE_PKG_DIR,
      encoding: 'utf8',
    });

    const rawReport = await fs.readFile(reportPath, 'utf8');
    const parsedReport = JSON.parse(rawReport);
    expect(parsedReport.files).toBeDefined();

    const imported = await orch.importMutationReport({
      reportPath,
      parent,
      max: 5,
      minSurvivors: 1,
    });
    expect(imported.proposed.length).toBeGreaterThanOrEqual(1);
    expect(imported.proposed[0]?.ticket.frontmatter.type).toBe('chore');
    expect(imported.proposed[0]?.ticket.frontmatter.role).toBe('solver');
  }, 30_000);
});
