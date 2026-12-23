import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import type { Survey } from '../types.ts';

/** Package manifests and the stack each one points to. */
const MANIFESTS: ReadonlyArray<readonly [file: string, stack: string]> = [
  ['package.json', 'Node.js'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['go.mod', 'Go'],
  ['Cargo.toml', 'Rust'],
  ['pom.xml', 'Java (Maven)'],
  ['build.gradle', 'Java/Kotlin (Gradle)'],
  ['build.gradle.kts', 'Java/Kotlin (Gradle)'],
  ['Gemfile', 'Ruby'],
  ['composer.json', 'PHP'],
  ['mix.exs', 'Elixir'],
  ['pubspec.yaml', 'Dart/Flutter'],
  ['deno.json', 'Deno'],
];
const ADR_DIRECTORIES = ['docs/adr', 'docs/decisions', 'adr'] as const;
const SCRIPT_NAMES = ['test', 'lint', 'typecheck', 'build'] as const;
const ROOT_DOCUMENTS = /^(readme|contributing|architecture)(\.[a-z]+)?$/i;
const MAX_FILES = 60;
const MAX_DEPTH = 4;

function markdownFiles(root: string, relativeDir: string, depth = 0): string[] {
  const absolute = path.join(root, relativeDir);
  if (depth > MAX_DEPTH || !existsSync(absolute)) {
    return [];
  }
  return readdirSync(absolute, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const relative = `${relativeDir}/${entry.name}`;
      if (entry.isDirectory()) {
        return markdownFiles(root, relative, depth + 1);
      }
      return entry.isFile() && /\.(md|mdx)$/i.test(entry.name) ? [relative] : [];
    });
}

function readScripts(root: string): { scripts: Record<string, string>; typescript: boolean } {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
    const manifest = (parsed ?? {}) as {
      scripts?: Record<string, unknown>;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    const scripts: Record<string, string> = {};
    for (const name of SCRIPT_NAMES) {
      const command = manifest.scripts?.[name];
      if (typeof command === 'string') {
        scripts[name] = command;
      }
    }
    const typescript =
      manifest.dependencies?.typescript !== undefined ||
      manifest.devDependencies?.typescript !== undefined;
    return { scripts, typescript };
  } catch {
    return { scripts: {}, typescript: false };
  }
}

/** Reads the README, docs, ADR folders and manifests. It never writes. */
export function scanRepo(root: string): Survey {
  const present = MANIFESTS.filter(([file]) => existsSync(path.join(root, file)));
  const { scripts, typescript } = readScripts(root);
  const stack = [...new Set(present.map(([, name]) => name))];
  if (typescript || existsSync(path.join(root, 'tsconfig.json'))) {
    stack.push('TypeScript');
  }
  const adrs = ADR_DIRECTORIES.flatMap((dir) => markdownFiles(root, dir));
  const adrSet = new Set(adrs);
  const rootDocuments = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isFile() && ROOT_DOCUMENTS.test(entry.name))
    .map((entry) => entry.name)
    .sort();
  const docs = [...rootDocuments, ...markdownFiles(root, 'docs').filter((f) => !adrSet.has(f))];
  return {
    manifests: present.map(([file]) => file),
    stack,
    docs: docs.slice(0, MAX_FILES),
    adrs: adrs.slice(0, MAX_FILES),
    scripts,
  };
}
