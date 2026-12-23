import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { GENERATED_DIRECTORIES, GENERATED_FILES, hasGeneratedHeader } from '../generator/index.ts';

function walk(root: string, rel: string): string[] {
  const dir = path.join(root, rel);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    return [];
  }
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const child = `${rel}/${entry.name}`;
    return entry.isDirectory() ? walk(root, child) : [child];
  });
}

/** Files under `root` that a previous `sync` could have written: they carry the header. */
export function scanGeneratedFiles(root: string): string[] {
  const candidates = [
    ...GENERATED_DIRECTORIES.flatMap((dir) => walk(root, dir)),
    ...GENERATED_FILES,
  ];
  return candidates
    .filter((rel) => existsSync(path.join(root, rel)))
    .filter((rel) => statSync(path.join(root, rel)).isFile())
    .filter((rel) => hasGeneratedHeader(readFileSync(path.join(root, rel), 'utf8')))
    .sort();
}
