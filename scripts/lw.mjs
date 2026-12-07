#!/usr/bin/env node
// Runs the bundled `loomwork` CLI while preserving the directory from which `pnpm lw` was called
// (`INIT_CWD` set by pnpm, or `process.cwd()`). Rebuilds `dist/loomwork.mjs` when missing or stale
// relative to `packages/cli/src` or `packages/core/src`.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPkg = path.join(root, 'packages/cli');
const bundlePath = path.join(cliPkg, 'dist/loomwork.mjs');
const bundleScript = path.join(cliPkg, 'scripts/bundle.mjs');
const cliSrcDir = path.join(cliPkg, 'src');
const coreSrcDir = path.join(root, 'packages/core/src');
const callerCwd = process.env.INIT_CWD ?? process.cwd();

function latestMtimeMs(dir) {
  if (!existsSync(dir)) {
    return 0;
  }
  let max = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const sub = latestMtimeMs(full);
      if (sub > max) {
        max = sub;
      }
    } else if (entry.isFile()) {
      const mtime = statSync(full).mtimeMs;
      if (mtime > max) {
        max = mtime;
      }
    }
  }
  return max;
}

function needsRebuild() {
  if (!existsSync(bundlePath)) {
    return true;
  }
  const bundleMtime = statSync(bundlePath).mtimeMs;
  return latestMtimeMs(cliSrcDir) > bundleMtime || latestMtimeMs(coreSrcDir) > bundleMtime;
}

if (needsRebuild()) {
  const buildResult = spawnSync(process.execPath, [bundleScript], {
    stdio: 'inherit',
    cwd: cliPkg,
  });
  if ((buildResult.status ?? 1) !== 0) {
    process.exit(buildResult.status ?? 1);
  }
}

const result = spawnSync(process.execPath, [bundlePath, ...process.argv.slice(2)], {
  stdio: 'inherit',
  cwd: callerCwd,
  env: { ...process.env, INIT_CWD: callerCwd },
});
process.exit(result.status ?? 1);
