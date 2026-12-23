import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC_ROOT = path.dirname(fileURLToPath(import.meta.url));
const MAX_LINES = 400;

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(path.join(dir, entry.name)) : [path.join(dir, entry.name)],
  );
}

describe('package layout', () => {
  it('AC5: every feature folder has an index.ts and no source file is over 400 lines', () => {
    const files = walk(SRC_ROOT).filter((file) => file.endsWith('.ts'));
    const folders = new Set(
      files.map((file) => path.dirname(file)).filter((dir) => dir !== SRC_ROOT),
    );

    expect(folders.size).toBeGreaterThan(0);
    for (const folder of folders) {
      expect(files, folder).toContain(path.join(folder, 'index.ts'));
    }
    for (const file of files) {
      if (file.endsWith('.generated.ts')) continue;
      const lines = readFileSync(file, 'utf8').split('\n').length;
      expect(lines, file).toBeLessThanOrEqual(MAX_LINES);
    }
  });
});
