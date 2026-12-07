import { chmodSync, mkdirSync, readFileSync, renameSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

export const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MONOREPO_ROOT = path.resolve(CLI_ROOT, '../..');
export const BUNDLE_REL_PATH = 'dist/loomwork.mjs';

export async function buildCliBundle(outRoot = CLI_ROOT) {
  const pkg = JSON.parse(readFileSync(path.join(CLI_ROOT, 'package.json'), 'utf8'));
  const outFile = path.join(outRoot, BUNDLE_REL_PATH);
  const outDir = path.dirname(outFile);
  mkdirSync(outDir, { recursive: true });
  const tmpFile = path.join(outDir, `.loomwork.${process.pid}.tmp.mjs`);

  await esbuild.build({
    entryPoints: [path.join(CLI_ROOT, 'src/main.ts')],
    outfile: tmpFile,
    absWorkingDir: MONOREPO_ROOT,
    bundle: true,
    minify: true,
    sourcemap: false,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    define: {
      __LOOMWORK_VERSION__: JSON.stringify(pkg.version),
    },
    banner: {
      js: [
        '#!/usr/bin/env node',
        "import { createRequire as __loomworkCreateRequire } from 'node:module';",
        'const require = __loomworkCreateRequire(import.meta.url);',
      ].join('\n'),
    },
  });

  chmodSync(tmpFile, 0o755);
  renameSync(tmpFile, outFile);
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildCliBundle();
}
