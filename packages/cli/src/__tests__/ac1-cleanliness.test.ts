import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const LEGACY_PATTERN = /fivold|tablero|backlogPath|BACKLOG_DISABLE_SYNC|pnpm backlog/i;
const SKIP_DIRS = new Set(['node_modules', '.orca', 'dist', 'coverage', '__tests__']);

function isIgnoredFile(relPath: string): boolean {
  const normalized = relPath.split(path.sep).join('/');
  if (
    normalized.endsWith('.test.ts') ||
    normalized.endsWith('.spec.ts') ||
    normalized.toLowerCase().includes('changelog')
  ) {
    return true;
  }
  return false;
}

function collectFiles(dir: string, root: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectFiles(full, root, out);
    } else if (entry.isFile()) {
      const rel = path.relative(root, full);
      if (!isIgnoredFile(rel)) {
        out.push(full);
      }
    }
  }
  return out;
}

function sanitizeAllowedCoreLabels(relPath: string, content: string): string {
  const normalized = relPath.split(path.sep).join('/');
  if (
    normalized === 'packages/orca-plugin/vendor/backlog-core.mjs' ||
    normalized === 'packages/orca-plugin/worker/worker.mjs'
  ) {
    // @loomwork/core intentionally translates "Full board" as "Tablero completo" and "Tablero · Fase" in es.
    return content.replaceAll('Tablero completo', '').replaceAll('Tablero · Fase', '');
  }
  return content;
}

describe('AC1: no legacy Fivold identifiers in orca-plugin or cli/src', () => {
  it('AC1: finds no fivold, tablero, backlogPath, BACKLOG_DISABLE_SYNC, or pnpm backlog outside tests and changelogs', () => {
    const targets = [
      path.join(REPO_ROOT, 'packages/orca-plugin'),
      path.join(REPO_ROOT, 'packages/cli/src'),
    ];
    const files = targets.flatMap((dir) => collectFiles(dir, REPO_ROOT));
    const hits: Array<{ file: string; line: number; match: string }> = [];

    for (const file of files) {
      const rel = path.relative(REPO_ROOT, file);
      const content = sanitizeAllowedCoreLabels(rel, readFileSync(file, 'utf8'));
      const lines = content.split(/\r?\n/);
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i] ?? '';
        const matched = LEGACY_PATTERN.exec(line);
        if (matched) {
          hits.push({ file: rel, line: i + 1, match: matched[0] });
        }
      }
    }

    expect(hits).toEqual([]);
  });
});
