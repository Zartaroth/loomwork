import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const INSTALLER_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FEATURES = ['checks', 'detect', 'prompts', 'roster', 'steps', 'write', 'summary'];

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    if (entry === '__tests__') {
      return [];
    }
    return statSync(full).isDirectory() ? sourceFiles(full) : [full];
  });
}

describe('AC6: installer structure', () => {
  it('AC6: every feature folder has an index.ts and no source file passes 400 lines', () => {
    for (const feature of FEATURES) {
      expect(existsSync(path.join(INSTALLER_DIR, feature, 'index.ts')), feature).toBe(true);
    }
    for (const file of sourceFiles(INSTALLER_DIR)) {
      const lines = readFileSync(file, 'utf8').split('\n').length;
      expect(lines, path.relative(INSTALLER_DIR, file)).toBeLessThanOrEqual(400);
    }
  });
});
