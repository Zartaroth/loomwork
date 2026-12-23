import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createIsolatedEnv } from '@loomwork/config/test-env';
import { describe, expect, it } from 'vitest';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const CLI_DIR = path.join(ROOT_DIR, 'packages/cli');

interface PackReport {
  files: { path: string }[];
}

type Manifest = Record<string, unknown>;

function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as Manifest;
}

describe('LW-0044 AC2: only `loomwork` is publishable', () => {
  const cli = readManifest(CLI_DIR);

  it('the CLI manifest is public and carries the npm metadata', () => {
    expect(cli.name).toBe('loomwork');
    expect(cli.private).toBe(false);
    expect(cli.publishConfig).toEqual({ access: 'public' });
    expect(cli.license).toBe('MIT');
    expect(cli.repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/Zartaroth/loomwork.git',
    });
    expect(cli.homepage).toBe('https://github.com/Zartaroth/loomwork#readme');
    expect(cli.bugs).toEqual({ url: 'https://github.com/Zartaroth/loomwork/issues' });
    expect(Array.isArray(cli.keywords)).toBe(true);
    expect((cli.keywords as string[]).length).toBeGreaterThan(2);
  });

  it('declares the bin without the ./ prefix, so npm publish does not rewrite it', () => {
    expect(cli.bin).toEqual({ loomwork: 'dist/loomwork.mjs' });
  });

  it('the author is the one the Owner gave (LW-0049), not a guessed value', () => {
    expect(cli.author).toBe('Jose David Salazar Benavente <jsalazarbenavente2014@gmail.com>');
  });

  it('keeps the files list and has no runtime dependencies', () => {
    expect(cli.files).toEqual(['dist/loomwork.mjs', 'dist/orca-plugin', 'README.md', 'LICENSE']);
    expect(cli.dependencies ?? {}).toEqual({});
  });

  it('every other workspace package, and the root, is private', () => {
    const dirs = readdirSync(path.join(ROOT_DIR, 'packages'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(ROOT_DIR, 'packages', entry.name));
    const others = [ROOT_DIR, ...dirs].filter((dir) => dir !== CLI_DIR);
    expect(others.length).toBeGreaterThan(5);
    for (const dir of others) {
      expect(readManifest(dir).private, path.relative(ROOT_DIR, dir) || 'root').toBe(true);
    }
  });

  it('npm pack --dry-run lists only the files the smoke checker allows', async () => {
    const iso = createIsolatedEnv({ tools: ['npm'] });
    try {
      const out = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        cwd: CLI_DIR,
        env: iso.env,
        encoding: 'utf8',
      });
      // npm 10/11 print an array, npm 12 an object keyed by package name.
      const parsed = JSON.parse(out) as PackReport[] | Record<string, PackReport>;
      const pack = Array.isArray(parsed) ? parsed[0] : parsed.loomwork;
      const files = (pack?.files ?? []).map((file) => file.path);
      const checks = (await import(
        /* @vite-ignore */ pathToFileURL(path.join(ROOT_DIR, 'scripts/smoke/checks.mjs')).href
      )) as { checkTarball(input: { files: string[]; packageJson: Manifest }): string[] };
      expect(checks.checkTarball({ files, packageJson: cli })).toEqual([]);
    } finally {
      iso.cleanup();
    }
  }, 30_000);
});

describe('LW-0044 AC3: release guide', () => {
  it('docs/release.md has the steps to build, publish and check a version (LW-0054)', () => {
    const guide = readFileSync(path.join(ROOT_DIR, 'docs/release.md'), 'utf8');
    const steps = [
      'pnpm build',
      'npm login',
      'npm publish --access public',
      'npm view loomwork version --prefer-online',
      'npx loomwork@latest --version',
    ];
    const positions = steps.map((step) => guide.indexOf(step));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual([...positions].sort((x, y) => x - y));
  });

  it('the README Contributing section links to it', () => {
    const readme = readFileSync(path.join(ROOT_DIR, 'README.md'), 'utf8');
    const contributing = readme.slice(readme.indexOf('## Contributing'));
    expect(contributing).toContain('docs/release.md');
  });
});
