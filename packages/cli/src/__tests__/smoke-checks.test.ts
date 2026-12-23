import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

interface TarballInput {
  readonly files: readonly string[];
  readonly packageJson: Record<string, unknown>;
}

interface EnvPaths {
  readonly home: string;
  readonly binDir: string;
  readonly orcaCommand: string;
}

interface SmokeChecks {
  checkTarball(input: TarballInput): string[];
  buildSmokeEnv(paths: EnvPaths): Record<string, string>;
  checkEnvironment(env: Record<string, string | undefined>, paths: EnvPaths): string[];
  checkOrcaLog(lines: readonly string[]): string[];
}

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const CHECKS_URL = pathToFileURL(path.join(ROOT_DIR, 'scripts/smoke/checks.mjs')).href;

async function loadChecks(): Promise<SmokeChecks> {
  return (await import(/* @vite-ignore */ CHECKS_URL)) as SmokeChecks;
}

const GOOD_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'dist/loomwork.mjs',
  'dist/orca-plugin/orca-plugin.json',
  'dist/orca-plugin/worker/worker.mjs',
  'dist/orca-plugin/panel/index.html',
];

const PATHS: EnvPaths = {
  home: '/tmp/smoke/home',
  binDir: '/tmp/smoke/bin',
  orcaCommand: '/tmp/smoke/bin/fake-orca',
};

describe('AC2: the tarball check', () => {
  it('AC2: accepts the expected listing with no dependencies', async () => {
    const { checkTarball } = await loadChecks();
    expect(checkTarball({ files: GOOD_FILES, packageJson: { name: 'loomwork' } })).toEqual([]);
    expect(checkTarball({ files: GOOD_FILES, packageJson: { dependencies: {} } })).toEqual([]);
  });

  it('AC2: names an unexpected file as the cause', async () => {
    const { checkTarball } = await loadChecks();
    const problems = checkTarball({
      files: [...GOOD_FILES, 'src/main.ts'],
      packageJson: {},
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('unexpected file');
    expect(problems[0]).toContain('src/main.ts');
  });

  it('AC2: names a missing required file as the cause', async () => {
    const { checkTarball } = await loadChecks();
    const problems = checkTarball({
      files: GOOD_FILES.filter((file) => file !== 'LICENSE'),
      packageJson: {},
    });
    expect(problems).toEqual([expect.stringContaining('missing file: LICENSE')]);
  });

  it('AC2: names non-empty dependencies as the cause', async () => {
    const { checkTarball } = await loadChecks();
    const problems = checkTarball({
      files: GOOD_FILES,
      packageJson: { dependencies: { zod: '^4.0.0' } },
    });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('dependencies');
    expect(problems[0]).toContain('zod');
  });
});

describe('AC3: the clean environment', () => {
  it('AC3: the builder never lets the caller HOME or ORCA_CLI_COMMAND through', async () => {
    const { buildSmokeEnv, checkEnvironment } = await loadChecks();
    const env = buildSmokeEnv(PATHS);
    expect(env.HOME).toBe(PATHS.home);
    expect(env.PATH).toBe(PATHS.binDir);
    expect(env.ORCA_CLI_COMMAND).toBe(PATHS.orcaCommand);
    expect(Object.keys(env).filter((key) => /^(GH_|GITHUB_|ORCA_)/.test(key))).toEqual([
      'ORCA_CLI_COMMAND',
    ]);
    expect(checkEnvironment(env, PATHS)).toEqual([]);
  });

  it('AC3: the check fails when HOME leaks in from the caller', async () => {
    const { buildSmokeEnv, checkEnvironment } = await loadChecks();
    const env = { ...buildSmokeEnv(PATHS), HOME: '/home/owner' };
    const problems = checkEnvironment(env, PATHS);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('HOME');
  });

  it('AC3: the check fails when ORCA_CLI_COMMAND or GitHub variables leak in', async () => {
    const { buildSmokeEnv, checkEnvironment } = await loadChecks();
    const clean = buildSmokeEnv(PATHS);
    const orca = checkEnvironment({ ...clean, ORCA_CLI_COMMAND: '/usr/bin/orca' }, PATHS);
    expect(orca).toEqual([expect.stringContaining('ORCA_CLI_COMMAND')]);
    const github = checkEnvironment(
      { ...clean, GITHUB_TOKEN: 'x', ORCA_TERMINAL_HANDLE: 'h' },
      PATHS,
    );
    expect(github.join('\n')).toContain('GITHUB_TOKEN');
    expect(github.join('\n')).toContain('ORCA_TERMINAL_HANDLE');
  });
});

describe('AC3: the fake Orca log', () => {
  it('AC3: accepts a plugin install without --approve', async () => {
    const { checkOrcaLog } = await loadChecks();
    expect(
      checkOrcaLog(['status', 'plugin list --json', 'plugin install /x/loomwork --json']),
    ).toEqual([]);
  });

  it('AC3: fails when Orca saw --approve', async () => {
    const { checkOrcaLog } = await loadChecks();
    const problems = checkOrcaLog(['plugin install /x/loomwork --approve ap1-abc']);
    expect(problems).toEqual([expect.stringContaining('--approve')]);
  });

  it('AC3: fails when no plugin install was seen at all', async () => {
    const { checkOrcaLog } = await loadChecks();
    expect(checkOrcaLog(['status'])).toEqual([expect.stringContaining('plugin install')]);
  });
});
