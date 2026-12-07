#!/usr/bin/env node
// Runs the bundled `loomwork` CLI while preserving the directory from which `pnpm lw` was called
// (`INIT_CWD` set by pnpm, or `process.cwd()`). Builds `dist/loomwork.mjs` first if missing.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cliPkg = path.join(root, 'packages/cli');
const bundlePath = path.join(cliPkg, 'dist/loomwork.mjs');
const bundleScript = path.join(cliPkg, 'scripts/bundle.mjs');
const callerCwd = process.env.INIT_CWD ?? process.cwd();

if (!existsSync(bundlePath)) {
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
