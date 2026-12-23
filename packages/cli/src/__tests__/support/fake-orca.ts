import { readFileSync } from 'node:fs';
import path from 'node:path';
import { writeExecutable } from '@loomwork/config/test-env';

const FIXTURES = path.resolve(import.meta.dirname, '../../installer/orca/__tests__/fixtures');

function fixture(name: string): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8');
}

/**
 * Writes a fake Orca CLI that serves the real Orca JSON fixtures and logs every call (its
 * arguments, one line each) to `logFile`. `plugin install` always asks for approval (exit 3), as
 * the real Orca does for a folder install, so the installer stops there.
 */
export function writeFakeOrca(file: string, logFile: string): void {
  const pluginList = JSON.parse(fixture('plugin-list.json')) as {
    result: { plugins: Array<{ pluginKey?: unknown }> };
  };
  // The fixture comes from a machine that has Loomwork installed; the test project does not.
  pluginList.result.plugins = pluginList.result.plugins.filter(
    (plugin) => !String(plugin.pluginKey).includes('loomwork'),
  );
  writeExecutable(
    file,
    `#!/usr/bin/env node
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
`,
  );
}
