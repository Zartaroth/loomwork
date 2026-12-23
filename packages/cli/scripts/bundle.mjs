import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

export const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MONOREPO_ROOT = path.resolve(CLI_ROOT, '../..');
export const BUNDLE_REL_PATH = 'dist/loomwork.mjs';
export const PLUGIN_ASSETS_REL_DIR = 'dist/orca-plugin';
export const PLUGIN_RUNTIME_FILES = [
  'orca-plugin.json',
  'worker/worker.mjs',
  'panel/index.html',
  'panel/app.js',
  'panel/styles.css',
  'editor/index.html',
  'editor/app.js',
  'editor/styles.css',
];

function copyPluginRuntimeAssets(outRoot) {
  const pluginSrcRoot = path.join(MONOREPO_ROOT, 'packages/orca-plugin');
  const outPluginDir = path.join(outRoot, PLUGIN_ASSETS_REL_DIR);
  const tmpPluginDir = path.join(outRoot, `dist/.orca-plugin.${process.pid}.tmp`);

  if (existsSync(tmpPluginDir)) {
    rmSync(tmpPluginDir, { recursive: true, force: true });
  }
  mkdirSync(tmpPluginDir, { recursive: true });

  for (const relPath of PLUGIN_RUNTIME_FILES) {
    const src = path.join(pluginSrcRoot, relPath);
    if (!existsSync(src)) {
      throw new Error(
        `Missing plugin artifact ${relPath} in ${pluginSrcRoot}. Run: pnpm --filter @loomwork/orca-plugin run build`,
      );
    }
    const dest = path.join(tmpPluginDir, relPath);
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(src, dest, { dereference: true });
  }

  if (existsSync(outPluginDir)) {
    rmSync(outPluginDir, { recursive: true, force: true });
  }
  renameSync(tmpPluginDir, outPluginDir);
}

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
      __LOOMWORK_NODE_RANGE__: JSON.stringify(pkg.engines?.node ?? '>=22'),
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
  copyPluginRuntimeAssets(outRoot);
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildCliBundle();
}
