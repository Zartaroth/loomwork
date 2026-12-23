import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const PACKAGE_ROOT = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(PACKAGE_ROOT, '../..');
const MAX_LINES = 400;
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface CheckResult {
  ok: boolean;
  message: string;
}
type CheckFn = (packageRoot: string) => Promise<CheckResult>;

async function loadCheck(): Promise<CheckFn> {
  const url = pathToFileURL(path.join(PACKAGE_ROOT, 'scripts/check-bundle.mjs')).href;
  const loaded = (await import(url)) as { checkSkillsModule: CheckFn };
  return loaded.checkSkillsModule;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === 'node_modules' || entry.name === '__snapshots__'
        ? []
        : sourceFiles(full);
    }
    return full.endsWith('.ts') && !full.endsWith('.generated.ts') ? [full] : [];
  });
}

describe('AC5: embedded skills module and size limits', () => {
  it('AC5: bundle:check passes on the committed generated module', async () => {
    const check = await loadCheck();
    expect((await check(PACKAGE_ROOT)).ok).toBe(true);
  });

  it('AC5: bundle:check fails when a skill changes without rebuilding', async () => {
    const check = await loadCheck();
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'lw-agents-bundle-'));
    dirs.push(tmp);
    cpSync(path.join(PACKAGE_ROOT, 'skills'), path.join(tmp, 'skills'), { recursive: true });
    cpSync(
      path.join(PACKAGE_ROOT, 'src/embedded/skills.generated.ts'),
      path.join(tmp, 'src/embedded/skills.generated.ts'),
    );
    const worker = path.join(tmp, 'skills/loomwork-worker/SKILL.md');
    writeFileSync(worker, `${readFileSync(worker, 'utf8')}\nExtra line.\n`, 'utf8');
    const result = await check(tmp);
    expect(result.ok).toBe(false);
    expect(result.message).toContain('skills.generated.ts');
  });

  it('AC5: the package declares bundle:check and the CLI bundle has no runtime dependencies', () => {
    const agents = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')) as {
      scripts: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(agents.scripts['bundle:check']).toBeDefined();
    expect(Object.keys(agents.dependencies ?? {})).not.toContain('@loomwork/cli');
    const cli = JSON.parse(
      readFileSync(path.join(REPO_ROOT, 'packages/cli/package.json'), 'utf8'),
    ) as { dependencies?: Record<string, string> };
    expect(Object.keys(cli.dependencies ?? {})).toEqual([]);
  });

  it('AC5: no agents or CLI agents source file is over 400 lines', () => {
    const roots = [
      path.join(PACKAGE_ROOT, 'src'),
      path.join(REPO_ROOT, 'packages/cli/src/commands/agents'),
    ];
    const files = roots.flatMap((root) =>
      statSync(root, { throwIfNoEntry: false }) ? sourceFiles(root) : [],
    );
    expect(files.length).toBeGreaterThan(0);
    const tooLong = files.filter(
      (file) => readFileSync(file, 'utf8').split('\n').length > MAX_LINES,
    );
    expect(tooLong).toEqual([]);
  });
});
