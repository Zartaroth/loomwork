import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function versionOf(file: string): string {
  const json = JSON.parse(readFileSync(path.join(PLUGIN_ROOT, file), 'utf8')) as {
    version: string;
  };
  return json.version;
}

describe('LW-0052 AC1: the plugin manifest carries the release version', () => {
  it('orca-plugin.json has the version of package.json (run `pnpm version-packages`)', () => {
    expect(versionOf('orca-plugin.json')).toBe(versionOf('package.json'));
  });
});
