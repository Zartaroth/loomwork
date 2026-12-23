import { describe, expect, it } from 'vitest';
import { HOME, makeDetectEnv } from '../../__tests__/helpers.ts';
import {
  detectExisting,
  detectGithub,
  detectOrca,
  detectPackageManager,
  detectTools,
} from '../index.ts';

const SHIM = `${HOME}/.config/orca/linux-orca-cli-shim/orca`;
const GH_AUTH = (scopes: string) =>
  `github.com\n  ✓ Logged in to github.com account tester\n  - Token scopes: ${scopes}\n`;

describe('AC3: detection with an injected environment', () => {
  it('AC3: finds AI tools by binary and by config folder', () => {
    const env = makeDetectEnv({
      root: '/work/demo',
      bins: { claude: '/bin/claude', agy: '/bin/agy' },
      files: [`${HOME}/.codex`, '/work/demo/.cursor'],
    });
    const found = detectTools(env);
    const byTool = Object.fromEntries(found.map((tool) => [tool.tool, tool.via]));
    expect(byTool).toEqual({
      claude: 'binary',
      antigravity: 'binary',
      codex: 'config',
      cursor: 'config',
    });
    expect(
      detectTools(makeDetectEnv({ bins: { gemini: '/bin/gemini' } })).map((t) => t.tool),
    ).toEqual(['antigravity']);
    expect(detectTools(makeDetectEnv())).toEqual([]);
  });

  it('AC3: finds Orca through $ORCA_CLI_COMMAND, orca-ide or the shim, and never the bare orca', async () => {
    const viaEnv = makeDetectEnv({
      env: { ORCA_CLI_COMMAND: '/opt/orca/cli' },
      files: ['/opt/orca/cli'],
      run: () => ({ code: 0, stdout: '', stderr: '' }),
    });
    expect(await detectOrca(viaEnv)).toMatchObject({ found: true, via: 'env', running: true });
    expect(viaEnv.calls).toEqual([{ command: '/opt/orca/cli', args: ['status'] }]);

    const viaIde = makeDetectEnv({ bins: { 'orca-ide': '/usr/bin/orca-ide' } });
    expect(await detectOrca(viaIde)).toMatchObject({ found: true, via: 'orca-ide' });

    const viaShim = makeDetectEnv({
      files: [SHIM],
      run: () => ({ code: 1, stdout: '', stderr: '' }),
    });
    expect(await detectOrca(viaShim)).toMatchObject({ found: true, via: 'shim', running: false });

    const bare = makeDetectEnv({ bins: { orca: '/usr/bin/orca' } });
    expect(await detectOrca(bare)).toMatchObject({ found: false, command: null });
    expect(bare.calls.some((call) => call.command === 'orca')).toBe(false);
  });

  it('AC3: tells gh missing, authenticated without project, and authenticated with it', async () => {
    expect(await detectGithub(makeDetectEnv())).toEqual({
      installed: false,
      authenticated: false,
      hasProjectScope: false,
    });
    const run =
      (stdout: string, code = 0) =>
      () => ({ code, stdout, stderr: '' });
    const bins = { gh: '/usr/bin/gh' };
    expect(await detectGithub(makeDetectEnv({ bins, run: run('', 1) }))).toMatchObject({
      installed: true,
      authenticated: false,
    });
    expect(
      await detectGithub(
        makeDetectEnv({ bins, run: run(GH_AUTH("'gist', 'read:project', 'repo'")) }),
      ),
    ).toEqual({ installed: true, authenticated: true, hasProjectScope: false });
    expect(
      await detectGithub(makeDetectEnv({ bins, run: run(GH_AUTH("'gist', 'project', 'repo'")) })),
    ).toEqual({ installed: true, authenticated: true, hasProjectScope: true });
  });

  it('AC3: a .backlog/ offers migrate and a .loomwork/ offers skipping finished steps', () => {
    const root = '/work/demo';
    expect(detectExisting(makeDetectEnv({ root, files: [`${root}/.backlog`] }))).toEqual({
      loomwork: false,
      legacyBacklog: true,
    });
    expect(detectExisting(makeDetectEnv({ root, files: [`${root}/.loomwork`] }))).toEqual({
      loomwork: true,
      legacyBacklog: false,
    });
  });

  it('AC3: maps the lockfile to the package manager', () => {
    const root = '/work/demo';
    const pm = (lock: string) =>
      detectPackageManager(makeDetectEnv({ root, files: [`${root}/${lock}`] }));
    expect(pm('pnpm-lock.yaml')).toBe('pnpm');
    expect(pm('package-lock.json')).toBe('npm');
    expect(pm('yarn.lock')).toBe('yarn');
    expect(pm('bun.lockb')).toBe('bun');
    expect(pm('uv.lock')).toBe('uv');
    expect(detectPackageManager(makeDetectEnv({ root }))).toBeNull();
  });
});
