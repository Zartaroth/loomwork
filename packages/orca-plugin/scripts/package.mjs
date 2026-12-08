// Packages the plugin into dist/fivold-backlog/ to install it with `orca plugin install`.
// Copies the plugin content without node_modules, .orca, dist or coverage, and
// fails if any symbolic link remains (Orca does not support symlinks in the plugin).
import { cpSync, existsSync, lstatSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST_ROOT = path.join(PLUGIN_ROOT, 'dist');
const OUT_DIR = path.join(DIST_ROOT, 'fivold-backlog');
const EXCLUDED_TOP_LEVEL = new Set(['node_modules', '.orca', 'dist', 'coverage']);

function isExcluded(src) {
  return EXCLUDED_TOP_LEVEL.has(path.basename(src));
}

function findSymlinks(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (lstatSync(full).isSymbolicLink()) {
      found.push(full);
    } else if (lstatSync(full).isDirectory()) {
      findSymlinks(full, found);
    }
  }
  return found;
}

// 1. Build the versioned bundles (vendor/, panel/).
execFileSync('pnpm', ['run', 'build'], { cwd: PLUGIN_ROOT, stdio: 'inherit' });

// 2. Regenerate dist/fivold-backlog/ from scratch.
if (existsSync(OUT_DIR)) rmSync(OUT_DIR, { recursive: true, force: true });
mkdirSync(OUT_DIR, { recursive: true });
// Entries are copied one by one because cpSync cannot copy a directory into itself (dist/).
for (const entry of readdirSync(PLUGIN_ROOT)) {
  const src = path.join(PLUGIN_ROOT, entry);
  if (isExcluded(src)) continue;
  cpSync(src, path.join(OUT_DIR, entry), { recursive: true });
}

// 3. Verify that no symbolic link remains inside the package.
const symlinks = findSymlinks(OUT_DIR);
if (symlinks.length > 0) {
  console.error('The package contains symbolic links, which Orca does not accept:');
  for (const link of symlinks) console.error(`  ${path.relative(PLUGIN_ROOT, link)}`);
  process.exit(1);
}

console.log(`Package ready: ${OUT_DIR}`);
console.log(`Install: orca plugin install ${path.relative(process.cwd(), OUT_DIR) || OUT_DIR}`);
