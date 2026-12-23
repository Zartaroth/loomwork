import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error -- plain .mjs script without declarations
import { checkTemplatesModule } from '../../scripts/check-bundle.mjs';

const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const tempDirs: string[] = [];

function copyPackage(): string {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'loomwork-templates-check-'));
  tempDirs.push(dir);
  cpSync(path.join(PACKAGE_ROOT, 'templates'), path.join(dir, 'templates'), { recursive: true });
  mkdirSync(path.join(dir, 'src'));
  cpSync(
    path.join(PACKAGE_ROOT, 'src/templates.generated.ts'),
    path.join(dir, 'src/templates.generated.ts'),
  );
  return dir;
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('templates:check', () => {
  it('AC4: passes on a clean tree', async () => {
    const result = await checkTemplatesModule(copyPackage());
    expect(result.ok).toBe(true);
  });

  it('AC4: fails when a source changes without regenerating', async () => {
    const dir = copyPackage();
    const file = path.join(dir, 'templates/en/docs/lessons.md');
    writeFileSync(file, `${readFileSync(file, 'utf8')}\nUnregenerated edit.\n`);

    const result = await checkTemplatesModule(dir);

    expect(result.ok).toBe(false);
    expect(result.message).toContain('templates:check');
  });
});
