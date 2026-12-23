// Copies the version of packages/orca-plugin/package.json into orca-plugin.json.
// `changeset version` bumps package.json files only, and the Orca plugin manifest
// must carry the release version so `loomwork upgrade` reinstalls the plugin.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pluginDir = path.join(root, 'packages', 'orca-plugin');
const manifestPath = path.join(pluginDir, 'orca-plugin.json');

const { version } = JSON.parse(readFileSync(path.join(pluginDir, 'package.json'), 'utf8'));
const manifest = readFileSync(manifestPath, 'utf8');
const updated = manifest.replace(/^(\s*"version":\s*)"[^"]*"/m, `$1"${version}"`);

if (updated === manifest) {
  console.log(`orca-plugin.json already at ${version}`);
} else {
  writeFileSync(manifestPath, updated);
  console.log(`orca-plugin.json -> ${version}`);
}
