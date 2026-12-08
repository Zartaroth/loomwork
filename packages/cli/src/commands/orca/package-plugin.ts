import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface PackageOrcaPluginOptions {
  callerCwd: string;
  dev?: boolean;
  out?: string;
}

export interface PackageOrcaPluginResult {
  id: string;
  name: string;
  version: string;
  dev: boolean;
  outDir: string;
  execution: string;
  capabilities: string[];
}

interface OrcaPluginManifest {
  id: string;
  name: string;
  version: string;
  execution?: string;
  capabilities?: Array<{ kind?: string }>;
  [key: string]: unknown;
}

const RUNTIME_FILES = [
  'worker/worker.mjs',
  'panel/index.html',
  'panel/app.js',
  'panel/styles.css',
  'editor/index.html',
  'editor/app.js',
  'editor/styles.css',
] as const;

function resolveBundledPluginDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(here, 'orca-plugin'),
    path.resolve(here, '../../../dist/orca-plugin'),
  ];
  for (const dir of candidates) {
    if (existsSync(path.join(dir, 'orca-plugin.json'))) {
      return dir;
    }
  }
  throw new Error(
    'Bundled Orca plugin assets were not found. Rebuild the CLI package (`pnpm --filter loomwork build`).',
  );
}

function resolveDefaultRepoRoot(callerCwd: string): string {
  try {
    const out = execFileSync('git', ['rev-parse', '--show-toplevel'], {
      cwd: callerCwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (out.length > 0) {
      return out;
    }
  } catch {
    // Fall back to callerCwd outside a git repository.
  }
  return path.resolve(callerCwd);
}

function findSymlinks(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const stat = lstatSync(full);
    if (stat.isSymbolicLink()) {
      found.push(full);
    } else if (stat.isDirectory()) {
      findSymlinks(full, found);
    }
  }
  return found;
}

/**
 * Packages the bundled Loomwork Orca plugin into a self-contained, symlink-free folder.
 */
export function packageOrcaPlugin(options: PackageOrcaPluginOptions): PackageOrcaPluginResult {
  const dev = Boolean(options.dev);
  const assetsDir = resolveBundledPluginDir();
  const rawManifest = readFileSync(path.join(assetsDir, 'orca-plugin.json'), 'utf8');
  const manifest = JSON.parse(rawManifest) as OrcaPluginManifest;

  const id = dev ? 'loomwork-dev' : manifest.id;
  const name = dev ? 'Loomwork (dev)' : manifest.name;
  manifest.id = id;
  manifest.name = name;

  const outDir = options.out
    ? path.resolve(options.callerCwd, options.out)
    : path.join(resolveDefaultRepoRoot(options.callerCwd), 'dist', 'orca-plugin', id);

  if (existsSync(outDir)) {
    rmSync(outDir, { recursive: true, force: true });
  }
  mkdirSync(outDir, { recursive: true });

  writeFileSync(
    path.join(outDir, 'orca-plugin.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  for (const relPath of RUNTIME_FILES) {
    const src = path.join(assetsDir, relPath);
    if (!existsSync(src)) {
      throw new Error(`Missing bundled plugin file: ${relPath}`);
    }
    const dest = path.join(outDir, relPath);
    mkdirSync(path.dirname(dest), { recursive: true });
    cpSync(src, dest, { dereference: true });
  }

  const symlinks = findSymlinks(outDir);
  if (symlinks.length > 0) {
    const rels = symlinks.map((link) => path.relative(outDir, link)).join(', ');
    throw new Error(`Packaged plugin contains symbolic links (not allowed by Orca): ${rels}`);
  }

  const capabilities = (manifest.capabilities ?? [])
    .map((cap) => cap.kind)
    .filter((kind): kind is string => typeof kind === 'string' && kind.length > 0);

  return {
    id,
    name,
    version: manifest.version,
    dev,
    outDir,
    execution: manifest.execution ?? 'trusted-worker',
    capabilities,
  };
}
