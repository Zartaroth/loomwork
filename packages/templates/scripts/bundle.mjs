import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import prettier from 'prettier';
import prettierConfig from '@loomwork/config/prettier';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GENERATED_REL_PATH = 'src/templates.generated.ts';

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
 * Reads `templates/<lang>/**` into `{ [lang]: { [path]: content } }`.
 * @param {string} packageRoot
 * @returns {Record<string, Record<string, string>>}
 */
export function readTemplateSources(packageRoot) {
  const root = path.join(packageRoot, 'templates');
  const languages = readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  /** @type {Record<string, Record<string, string>>} */
  const sources = {};
  for (const language of languages) {
    const langRoot = path.join(root, language);
    sources[language] = Object.fromEntries(
      listFiles(langRoot).map((file) => [file, readFileSync(path.join(langRoot, file), 'utf8')]),
    );
  }
  return sources;
}

/**
 * Compiles the Markdown sources into the formatted TypeScript module text.
 * @param {string} packageRoot
 * @returns {Promise<string>}
 */
export async function renderTemplatesModule(packageRoot) {
  const sources = readTemplateSources(packageRoot);
  const raw = [
    '// Generated file — do not edit by hand. Built by packages/templates/scripts/bundle.mjs.',
    `export const TEMPLATE_SOURCES: Readonly<Record<string, Readonly<Record<string, string>>>> = ${JSON.stringify(sources)};`,
    '',
  ].join('\n');
  return prettier.format(raw, { ...prettierConfig, parser: 'typescript' });
}

/**
 * Writes `src/templates.generated.ts` under `outRoot`.
 * @param {string} [packageRoot]
 * @param {string} [outRoot]
 */
export async function buildTemplatesModule(packageRoot = PACKAGE_ROOT, outRoot = packageRoot) {
  const moduleSource = await renderTemplatesModule(packageRoot);
  const outFile = path.join(outRoot, GENERATED_REL_PATH);
  const outDir = path.dirname(outFile);
  mkdirSync(outDir, { recursive: true });
  const tmpFile = path.join(outDir, `.templates.${process.pid}.tmp.ts`);
  writeFileSync(tmpFile, moduleSource, 'utf8');
  renameSync(tmpFile, outFile);
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildTemplatesModule();
}
