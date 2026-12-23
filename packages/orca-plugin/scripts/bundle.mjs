import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

export const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MONOREPO_ROOT = path.resolve(PLUGIN_ROOT, '../..');

export const BUNDLE_OUTPUTS = [
  'vendor/backlog-core.mjs',
  'worker/worker.mjs',
  'panel/app.js',
  'panel/styles.css',
  'editor/app.js',
  'editor/styles.css',
];

export async function buildAllBundles(outRoot = PLUGIN_ROOT) {
  mkdirSync(path.join(outRoot, 'vendor'), { recursive: true });
  mkdirSync(path.join(outRoot, 'worker'), { recursive: true });
  mkdirSync(path.join(outRoot, 'panel'), { recursive: true });
  mkdirSync(path.join(outRoot, 'editor'), { recursive: true });

  await esbuild.build({
    entryPoints: [path.join(MONOREPO_ROOT, 'packages/core/src/index.ts')],
    outfile: path.join(outRoot, 'vendor/backlog-core.mjs'),
    absWorkingDir: MONOREPO_ROOT,
    bundle: true,
    minify: true,
    sourcemap: false,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    banner: {
      js: "// Bundle generated from @loomwork/core for isolated execution in Orca without node_modules.\nimport { createRequire as __backlogCreateRequire } from 'node:module';\nconst require = __backlogCreateRequire(import.meta.url);",
    },
  });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/worker.ts')],
    outfile: path.join(outRoot, 'worker/worker.mjs'),
    absWorkingDir: MONOREPO_ROOT,
    bundle: true,
    minify: true,
    sourcemap: false,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    plugins: [
      {
        name: 'resolve-vendor-core',
        setup(build) {
          build.onResolve({ filter: /vendor\/backlog-core\.mjs$/ }, () => ({
            path: path.join(MONOREPO_ROOT, 'packages/core/src/index.ts'),
          }));
        },
      },
    ],
    banner: {
      js: "// Bundled worker for isolated execution in Orca without node_modules.\nimport { createRequire as __loomworkCreateRequire } from 'node:module';\nconst require = __loomworkCreateRequire(import.meta.url);",
    },
  });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/panel/main.ts')],
    outfile: path.join(outRoot, 'panel/app.js'),
    absWorkingDir: PLUGIN_ROOT,
    bundle: true,
    minify: false,
    sourcemap: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/editor/main.ts')],
    outfile: path.join(outRoot, 'editor/app.js'),
    absWorkingDir: PLUGIN_ROOT,
    bundle: true,
    minify: false,
    sourcemap: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
  });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/host/theme.css')],
    outfile: path.join(outRoot, 'panel/styles.css'),
    absWorkingDir: PLUGIN_ROOT,
    bundle: true,
    minify: false,
    sourcemap: false,
  });

  await esbuild.build({
    entryPoints: [path.join(PLUGIN_ROOT, 'src/host/theme.css')],
    outfile: path.join(outRoot, 'editor/styles.css'),
    absWorkingDir: PLUGIN_ROOT,
    bundle: true,
    minify: false,
    sourcemap: false,
  });
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildAllBundles();
}
