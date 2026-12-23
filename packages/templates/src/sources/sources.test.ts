import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const TEMPLATES_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../templates',
);

function listFiles(dir: string, prefix = ''): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`],
    )
    .sort();
}

function headingCounts(markdown: string): number[] {
  const counts = [0, 0, 0, 0, 0, 0];
  let inFence = false;
  for (const line of markdown.split('\n')) {
    if (line.startsWith('```')) inFence = !inFence;
    const match = inFence ? null : /^(#{1,6})\s/.exec(line);
    if (match?.[1]) counts[match[1].length - 1] = (counts[match[1].length - 1] ?? 0) + 1;
  }
  return counts;
}

describe('template sources', () => {
  it('AC1: en and es list exactly the same files, with the same heading structure', () => {
    const en = listFiles(path.join(TEMPLATES_ROOT, 'en'));
    const es = listFiles(path.join(TEMPLATES_ROOT, 'es'));

    expect(en.length).toBeGreaterThanOrEqual(9);
    expect(es).toEqual(en);
    for (const file of en) {
      const enText = readFileSync(path.join(TEMPLATES_ROOT, 'en', file), 'utf8');
      const esText = readFileSync(path.join(TEMPLATES_ROOT, 'es', file), 'utf8');
      expect(headingCounts(esText), file).toEqual(headingCounts(enText));
    }
  });
});
