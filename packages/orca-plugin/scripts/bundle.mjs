import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MONOREPO_ROOT = path.resolve(ROOT_DIR, '../..');

async function buildBundles() {
  mkdirSync(path.join(ROOT_DIR, 'vendor'), { recursive: true });
  mkdirSync(path.join(ROOT_DIR, 'panel'), { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(MONOREPO_ROOT, 'tools/backlog/src/index.ts')],
    outfile: path.join(ROOT_DIR, 'vendor/backlog-core.mjs'),
    bundle: true,
    minify: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    banner: {
      js: "// Bundle generado desde @fivold/backlog para ejecución aislada en Orca sin node_modules.\nimport { createRequire as __backlogCreateRequire } from 'node:module';\nconst require = __backlogCreateRequire(import.meta.url);",
    },
  });

  await esbuild.build({
    entryPoints: [path.join(ROOT_DIR, 'src/panel/main.ts')],
    outfile: path.join(ROOT_DIR, 'panel/app.js'),
    bundle: true,
    minify: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  });
}

await buildBundles();
