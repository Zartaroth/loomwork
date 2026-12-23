import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BacklogError } from '../../../domain/index.ts';
import { runMigrationGit } from '../../../migrations/helpers.ts';
import { resolveCodeCommitSha } from '../code-git.ts';

const PACKAGES_DIR = fileURLToPath(new URL('../../../../../', import.meta.url));

let tempDir: string;

beforeEach(async () => {
  tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-git-errors-'));
});

afterEach(async () => {
  await fs.rm(tempDir, { recursive: true, force: true });
});

async function listSourceFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'node_modules') continue;
      files.push(...(await listSourceFiles(full)));
    } else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts')) {
      files.push(full);
    }
  }
  return files;
}

describe('git error messages (LW-0038)', () => {
  it('AC1: no source file builds the Spanish "Error ejecutando git" message', async () => {
    const packageDirs = await fs.readdir(PACKAGES_DIR, { withFileTypes: true });
    const offenders: string[] = [];
    for (const pkg of packageDirs) {
      if (!pkg.isDirectory()) continue;
      const srcDir = path.join(PACKAGES_DIR, pkg.name, 'src');
      const exists = await fs
        .stat(srcDir)
        .then(() => true)
        .catch(() => false);
      if (!exists) continue;
      for (const file of await listSourceFiles(srcDir)) {
        const content = await fs.readFile(file, 'utf8');
        if (content.includes('Error ejecutando')) offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('AC2: a failing git command through the code helper throws GIT_ERROR "git <args> failed: <detail>"', async () => {
    const error = await resolveCodeCommitSha(tempDir, 'lw-no-such-ref').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(BacklogError);
    const message = (error as BacklogError).message;
    expect(message.startsWith('git ')).toBe(true);
    expect(message).toContain('failed:');
    expect((error as BacklogError).code).toBe('GIT_ERROR');
  });

  it('AC2: a failing git command through the migration helper uses the same message shape', async () => {
    const error = await runMigrationGit(tempDir, ['lw-no-such-subcommand']).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(BacklogError);
    const message = (error as BacklogError).message;
    expect(message.startsWith('git lw-no-such-subcommand failed:')).toBe(true);
    expect((error as BacklogError).code).toBe('GIT_ERROR');
  });
});
