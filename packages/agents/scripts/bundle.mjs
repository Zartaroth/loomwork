import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import prettierConfig from '@loomwork/config/prettier';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GENERATED_REL_PATH = 'src/embedded/skills.generated.ts';

/**
 * Lists the files under `dir` as `/`-separated relative paths, sorted.
 * @param {string} dir
 * @param {string} [prefix]
 * @returns {string[]}
 */
function listFiles(dir, prefix = '') {
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) =>
      entry.isDirectory()
        ? listFiles(path.join(dir, entry.name), `${prefix}${entry.name}/`)
        : [`${prefix}${entry.name}`],
    )
    .sort();
}

/**
 * Reads `skills/<name>/**` into `{ [name]: { [path]: content } }`.
 * @param {string} packageRoot
 * @returns {Record<string, Record<string, string>>}
 */
export function readSkillSources(packageRoot) {
  const root = path.join(packageRoot, 'skills');
  const names = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  /** @type {Record<string, Record<string, string>>} */
  const sources = {};
  for (const name of names) {
    const skillRoot = path.join(root, name);
    sources[name] = Object.fromEntries(
      listFiles(skillRoot).map((file) => [file, readFileSync(path.join(skillRoot, file), 'utf8')]),
    );
  }
  return sources;
}

/**
 * Compiles the skill folders into the formatted TypeScript module text.
 * @param {string} packageRoot
 * @returns {Promise<string>}
 */
export async function renderSkillsModule(packageRoot) {
  const sources = readSkillSources(packageRoot);
  const raw = [
    '// Generated file — do not edit by hand. Built by packages/agents/scripts/bundle.mjs.',
    `export const SKILL_SOURCES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(sources)};`,
    '',
  ].join('\n');
  return prettier.format(raw, { ...prettierConfig, parser: 'typescript' });
}

/**
 * Writes `src/embedded/skills.generated.ts` under `outRoot`.
 * @param {string} [packageRoot]
 * @param {string} [outRoot]
 */
export async function buildSkillsModule(packageRoot = PACKAGE_ROOT, outRoot = packageRoot) {
  const moduleSource = await renderSkillsModule(packageRoot);
  const outFile = path.join(outRoot, GENERATED_REL_PATH);
  const outDir = path.dirname(outFile);
  mkdirSync(outDir, { recursive: true });
  const tmpFile = path.join(outDir, `.skills.${process.pid}.tmp.ts`);
  writeFileSync(tmpFile, moduleSource, 'utf8');
  renameSync(tmpFile, outFile);
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildSkillsModule();
}
