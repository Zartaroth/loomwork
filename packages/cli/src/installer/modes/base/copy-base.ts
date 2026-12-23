import { existsSync, lstatSync, mkdirSync, readdirSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import type { BaseReport } from '../types.ts';

const EXCLUDED_NAMES = new Set(['.git']);

function walk(dir: string, prefix: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      if (EXCLUDED_NAMES.has(entry.name)) {
        return [];
      }
      const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        return walk(path.join(dir, entry.name), relative);
      }
      // Links and special files are not followed: only regular files travel.
      return entry.isFile() ? [relative] : [];
    });
}

/**
 * Copies the base into `target`. `.git` is left out and a file the target already has is never
 * overwritten: it is listed as skipped.
 */
export function copyBase(sourceDir: string, target: string, source: string): BaseReport {
  const copied: string[] = [];
  const skipped: string[] = [];
  for (const relative of walk(sourceDir, '')) {
    const destination = path.join(target, relative);
    if (existsSync(destination) || isLink(destination)) {
      skipped.push(relative);
      continue;
    }
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(path.join(sourceDir, relative), destination);
    copied.push(relative);
  }
  return { source, copied, skipped };
}

function isLink(file: string): boolean {
  try {
    return lstatSync(file).isSymbolicLink();
  } catch {
    return false;
  }
}
