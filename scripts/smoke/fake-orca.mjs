import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const FIXTURES = 'packages/cli/src/installer/orca/__tests__/fixtures';

/**
 * Writes a fake Orca CLI that serves the real Orca JSON fixtures and logs every call
 * (its arguments, one line each) to `logFile`. `plugin install` always asks for approval
 * (exit 3), as the real Orca does for a folder install, so the installer must stop there.
 */
export function writeFakeOrca({ file, logFile, repoRoot }) {
  const fixture = (name) => readFileSync(path.join(repoRoot, FIXTURES, name), 'utf8');
  const pluginList = JSON.parse(fixture('plugin-list.json'));
  // The fixture comes from a machine that has Loomwork installed; the demo project does not.
  pluginList.result.plugins = pluginList.result.plugins.filter(
    (plugin) => !String(plugin.pluginKey).includes('loomwork'),
  );
  const script = `#!/usr/bin/env node
const { appendFileSync } = require('node:fs');

const args = process.argv.slice(2);
appendFileSync(${JSON.stringify(logFile)}, args.join(' ') + '\\n');
const key = args.slice(0, 2).join(' ');
const PLUGIN_LIST = ${JSON.stringify(JSON.stringify(pluginList))};
const APPROVAL = ${JSON.stringify(fixture('plugin-install-approval-required.json'))};
if (key === 'plugin list') {
  process.stdout.write(PLUGIN_LIST);
} else if (key === 'plugin install') {
  process.stdout.write(APPROVAL);
  process.exit(3);
} else if (args[0] !== 'status') {
  process.stdout.write('{"ok":true,"result":{}}');
}
`;
  writeFileSync(file, script);
  chmodSync(file, 0o755);
}

export function readOrcaLog(logFile) {
  try {
    return readFileSync(logFile, 'utf8').split('\n').filter(Boolean);
  } catch {
    return [];
  }
}
