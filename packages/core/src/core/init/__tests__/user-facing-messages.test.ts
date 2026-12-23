import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { readBacklogConfig } from '../../../infra/index.ts';
import { DEFAULT_BACKLOG_README } from '../init-config.ts';

const PACKAGES_DIR = fileURLToPath(new URL('../../../../../', import.meta.url));
const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      files.push(...(await listSourceFiles(full)));
    } else if (
      entry.name.endsWith('.ts') &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      files.push(full);
    }
  }
  return files;
}

describe('user-facing messages say `loomwork`, not `pnpm lw`', () => {
  it('AC1: no non-test source under packages/*/src mentions `pnpm lw`', async () => {
    const packageDirs = await fs.readdir(PACKAGES_DIR, { withFileTypes: true });
    const offenders: string[] = [];
    for (const pkg of packageDirs.filter((entry) => entry.isDirectory())) {
      const srcDir = path.join(PACKAGES_DIR, pkg.name, 'src');
      const stat = await fs.stat(srcDir).catch(() => null);
      if (!stat?.isDirectory()) continue;
      for (const file of await listSourceFiles(srcDir)) {
        const lines = (await fs.readFile(file, 'utf8')).split('\n');
        lines.forEach((line, index) => {
          if (line.includes('pnpm lw')) {
            offenders.push(`${path.relative(PACKAGES_DIR, file)}:${index + 1}`);
          }
        });
      }
    }
    expect(offenders).toEqual([]);
  });

  it('AC2: the NOT_INITIALIZED error tells the user to run `loomwork init`', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-msg-'));
    tempDirs.push(dir);
    const error = await readBacklogConfig(dir).then(
      () => null,
      (caught: unknown) => caught as { code?: string; message: string },
    );
    expect(error?.code).toBe('NOT_INITIALIZED');
    expect(error?.message).toContain('loomwork init');
  });

  it('AC2: the generated README uses `loomwork board` and no PREFIJO placeholder', () => {
    expect(DEFAULT_BACKLOG_README).toContain('loomwork board');
    expect(DEFAULT_BACKLOG_README).not.toContain('PREFIJO');
  });
});
