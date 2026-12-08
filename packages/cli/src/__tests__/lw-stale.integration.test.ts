import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const MONOREPO_ROOT = path.resolve(CLI_ROOT, '../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');
const BUNDLE_SCRIPT = path.join(CLI_ROOT, 'scripts/bundle.mjs');
const LW_SCRIPT = path.join(MONOREPO_ROOT, 'scripts/lw.mjs');
const TOUCHED_SRC = path.join(CLI_ROOT, 'src/main.ts');

describe('scripts/lw.mjs stale bundle rebuild', () => {
  it('rebuilds dist/loomwork.mjs when a source file has a newer mtime than the bundle', async () => {
    await execFileAsync(process.execPath, [BUNDLE_SCRIPT], { cwd: CLI_ROOT, encoding: 'utf8' });
    const beforeBundleStat = await fs.stat(BIN_PATH);
    const origSrcStat = await fs.stat(TOUCHED_SRC);

    try {
      await new Promise((resolve) => setTimeout(resolve, 40));
      const touchedAt = new Date();
      await fs.utimes(TOUCHED_SRC, touchedAt, touchedAt);

      const res = await execFileAsync(process.execPath, [LW_SCRIPT, '--version'], {
        cwd: MONOREPO_ROOT,
        encoding: 'utf8',
      });
      expect(res.stdout.trim()).toMatch(/^\d+\.\d+\.\d+/);

      const afterBundleStat = await fs.stat(BIN_PATH);
      expect(afterBundleStat.mtimeMs).toBeGreaterThan(beforeBundleStat.mtimeMs);
    } finally {
      await fs.utimes(TOUCHED_SRC, origSrcStat.atime, origSrcStat.mtime);
    }
  });
});
