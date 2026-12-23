import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const coreDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const strykerBin = path.join(coreDir, 'node_modules/.bin/stryker');
const vitestPlugin = require.resolve('@stryker-mutator/vitest-runner', { paths: [coreDir] });

const rawArgs = process.argv.slice(2);
const args = rawArgs[0] === '--' ? rawArgs.slice(1) : rawArgs;

function isExistingConfigOutsideCore(arg) {
  if (!arg || arg.startsWith('-')) {
    return false;
  }
  const resolved = path.resolve(coreDir, arg);
  const rel = path.relative(coreDir, resolved);
  return (rel.startsWith('..') || path.isAbsolute(rel)) && fs.existsSync(resolved);
}

const firstArg = args[0];
if (isExistingConfigOutsideCore(firstArg)) {
  const configPath = path.resolve(coreDir, firstArg);
  const configDir = path.dirname(configPath);
  const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

  if (!Array.isArray(config.plugins) || config.plugins.length === 0) {
    config.plugins = [vitestPlugin];
  }
  if (Array.isArray(config.mutate)) {
    config.mutate = config.mutate.map((entry) =>
      path.isAbsolute(entry) ? path.relative(configDir, entry) : entry,
    );
  }
  if (config.vitest && typeof config.vitest === 'object' && config.vitest.related === undefined) {
    config.vitest.related = false;
  }

  const preparedConfigPath = path.join(configDir, '.stryker-prepared.config.json');
  fs.writeFileSync(preparedConfigPath, JSON.stringify(config, null, 2), 'utf8');

  const nodeModulesLink = path.join(configDir, 'node_modules');
  let createdNodeModulesLink = false;
  if (!fs.existsSync(nodeModulesLink)) {
    fs.symlinkSync(path.join(coreDir, 'node_modules'), nodeModulesLink);
    createdNodeModulesLink = true;
  }

  try {
    const result = spawnSync(strykerBin, ['run', preparedConfigPath, ...args.slice(1)], {
      cwd: configDir,
      stdio: 'inherit',
    });
    process.exit(result.status ?? 1);
  } finally {
    fs.rmSync(preparedConfigPath, { force: true });
    if (createdNodeModulesLink) {
      fs.rmSync(nodeModulesLink, { force: true });
    }
  }
}

const hasPluginsFlag = args.some((a) => a === '--plugins' || a.startsWith('--plugins='));
const finalArgs = hasPluginsFlag ? ['run', ...args] : ['run', '--plugins', vitestPlugin, ...args];
const result = spawnSync(strykerBin, finalArgs, { cwd: coreDir, stdio: 'inherit' });
process.exit(result.status ?? 1);
