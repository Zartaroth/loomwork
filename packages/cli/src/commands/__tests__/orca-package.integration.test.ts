import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readdirSync } from 'node:fs';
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

function findSymlinks(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) {
      found.push(full);
    } else if (stat.isDirectory()) {
      findSymlinks(full, found);
    }
  }
  return found;
}

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

describe('AC2: loomwork orca package', () => {
  it('AC2: packages plugin with id loomwork (default) and loomwork-dev (--dev, name ending in (dev)) with zero symlinks, and works from packed CLI', async () => {
    const outProd = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-orca-pkg-prod-'));
    const outDev = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-orca-pkg-dev-'));
    const packDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-orca-pack-'));
    const installDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-orca-consumer-'));
    const outPacked = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-orca-pkg-packed-'));
    tempDirs.push(outProd, outDev, packDir, installDir, outPacked);

    const prodRes = await execFileAsync(
      process.execPath,
      [BIN_PATH, 'orca', 'package', '--out', outProd],
      { encoding: 'utf8' },
    );
    expect(prodRes.stdout).toContain(outProd);
    expect(prodRes.stdout).toContain('workspace:read');
    expect(prodRes.stdout).toContain('workspace:write');
    expect(prodRes.stdout).toContain('agent:read');
    expect(prodRes.stdout).toContain('settings:own');
    expect(prodRes.stdout).toContain('storage:own');

    const prodManifest = JSON.parse(
      await fs.readFile(path.join(outProd, 'orca-plugin.json'), 'utf8'),
    ) as {
      id: string;
      name: string;
      main: string;
      contributes: {
        customEditors: Array<{ extensions: string[]; filenames: string[] }>;
        commands: Array<{ title: string }>;
        settings: Array<{ key: string }>;
      };
    };
    expect(prodManifest.id).toBe('loomwork');
    expect(prodManifest.name).toBe('Loomwork');
    expect(prodManifest.main).toBe('worker/worker.mjs');
    expect(prodManifest.contributes.customEditors[0]?.extensions).toEqual(['.loomwork']);
    expect(prodManifest.contributes.customEditors[0]?.filenames).toEqual(['board.loomwork']);
    expect(prodManifest.contributes.commands[0]?.title).toBe('Loomwork: open board');
    expect(prodManifest.contributes.settings[0]?.key).toBe('loomworkPath');

    for (const rel of [
      'orca-plugin.json',
      'worker/worker.mjs',
      'panel/index.html',
      'panel/app.js',
      'panel/styles.css',
      'editor/index.html',
      'editor/app.js',
      'editor/styles.css',
    ]) {
      expect(existsSync(path.join(outProd, rel))).toBe(true);
    }
    expect(existsSync(path.join(outProd, 'node_modules'))).toBe(false);
    expect(findSymlinks(outProd)).toEqual([]);

    await execFileAsync(process.execPath, [BIN_PATH, 'orca', 'package', '--dev', '--out', outDev], {
      encoding: 'utf8',
    });
    const devManifest = JSON.parse(
      await fs.readFile(path.join(outDev, 'orca-plugin.json'), 'utf8'),
    ) as { id: string; name: string };
    expect(devManifest.id).toBe('loomwork-dev');
    expect(devManifest.name).toBe('Loomwork (dev)');
    expect(devManifest.name.endsWith('(dev)')).toBe(true);
    expect(findSymlinks(outDev)).toEqual([]);

    await execFileAsync('pnpm', ['pack', '--pack-destination', packDir], {
      cwd: CLI_ROOT,
      encoding: 'utf8',
    });
    const tgz = (await fs.readdir(packDir)).find((f) => f.endsWith('.tgz'));
    expect(tgz).toBeDefined();

    await fs.writeFile(
      path.join(installDir, 'package.json'),
      JSON.stringify({ name: 'orca-consumer', version: '1.0.0', private: true }, null, 2),
      'utf8',
    );
    await execFileAsync(
      'npm',
      ['install', '--offline', '--no-audit', '--no-fund', path.join(packDir, tgz ?? '')],
      { cwd: installDir, encoding: 'utf8' },
    );

    await execFileAsync(
      'npx',
      ['--offline', '--no-install', 'loomwork', 'orca', 'package', '--out', outPacked],
      { cwd: installDir, encoding: 'utf8' },
    );
    const packedManifest = JSON.parse(
      await fs.readFile(path.join(outPacked, 'orca-plugin.json'), 'utf8'),
    ) as { id: string };
    expect(packedManifest.id).toBe('loomwork');
    expect(existsSync(path.join(outPacked, 'worker/worker.mjs'))).toBe(true);
    expect(findSymlinks(outPacked)).toEqual([]);
  }, 30_000);
});
