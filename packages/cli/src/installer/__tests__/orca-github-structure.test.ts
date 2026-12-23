import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { makeTempRoot } from './helpers.ts';
import { writeGitignore } from '../write/gitignore.ts';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (entry === '__tests__') {
      return [];
    }
    return statSync(full).isDirectory() ? sourceFiles(full) : [full];
  });
}

describe('AC5: structure', () => {
  it('AC5: .loomwork-cache/ is ignored and the new folders are small and have an index', () => {
    const root = makeTempRoot();
    writeGitignore(root);
    const lines = readFileSync(path.join(root, '.gitignore'), 'utf8').split('\n');
    expect(lines).toContain('.loomwork-cache/');
    expect(lines).toContain('.loomwork/');
    for (const feature of ['installer/orca', 'installer/github', 'commands/upgrade']) {
      expect(existsSync(path.join(SRC, feature, 'index.ts')), feature).toBe(true);
      for (const file of sourceFiles(path.join(SRC, feature))) {
        expect(readFileSync(file, 'utf8').split('\n').length, file).toBeLessThanOrEqual(400);
      }
    }
  });
});
