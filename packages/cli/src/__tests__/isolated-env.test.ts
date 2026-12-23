import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createIsolatedEnv, type IsolatedEnv } from '@loomwork/config/test-env';
import { createCliEnv, type CliEnv } from './support/isolated-env.ts';

const CANARIES = {
  LW_CANARY_PLAIN: 'caller',
  ORCA_CLI_COMMAND: '/caller/orca-ide',
  ORCA_AGENT_SESSION_ID: 'caller-session',
  GH_TOKEN: 'caller-token',
  GITHUB_TOKEN: 'caller-token',
  LOOMWORK_ROLE: 'owner',
  VITEST: 'caller',
};
const BLOCKED_PREFIXES = ['ORCA_', 'GH_', 'GITHUB_', 'LOOMWORK_'];
const SET_ON_PURPOSE = new Set([
  'PATH',
  'HOME',
  'USERPROFILE',
  'ORCA_CLI_COMMAND',
  'LOOMWORK_DISABLE_SYNC',
  'BACKLOG_DISABLE_SYNC',
  'BACKLOG_DISABLE_PUSH',
  'GIT_CONFIG_NOSYSTEM',
  'LANG',
  'NO_COLOR',
]);

const opened: Array<{ cleanup(): void }> = [];
const saved: Record<string, string | undefined> = {};

function plantCanaries(): void {
  for (const [key, value] of Object.entries(CANARIES)) {
    saved[key] = process.env[key];
    process.env[key] = value;
  }
}

afterEach(() => {
  for (const [key, value] of Object.entries(saved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  for (const item of opened.splice(0)) item.cleanup();
});

function open<T extends { cleanup(): void }>(item: T): T {
  opened.push(item);
  return item;
}

function resolvable(name: string, env: Record<string, string | undefined>): boolean {
  return (env.PATH ?? '')
    .split(path.delimiter)
    .filter(Boolean)
    .some((dir) => existsSync(path.join(dir, name)));
}

describe('AC1: the isolated test env is built from scratch', () => {
  it('has no key from the caller beyond the ones it sets', () => {
    plantCanaries();
    const iso: IsolatedEnv = open(createIsolatedEnv());
    for (const key of Object.keys(CANARIES)) {
      expect(iso.env).not.toHaveProperty(key);
    }
    for (const key of Object.keys(iso.env)) {
      expect(SET_ON_PURPOSE.has(key), `unexpected key ${key}`).toBe(true);
    }
    const blocked = Object.keys(iso.env).filter(
      (key) => BLOCKED_PREFIXES.some((p) => key.startsWith(p)) && !SET_ON_PURPOSE.has(key),
    );
    expect(blocked).toEqual([]);
    expect(iso.env.HOME).toBe(iso.home);
    expect(iso.home.startsWith(process.env.HOME ?? '\0')).toBe(false);
  });

  it('has a PATH that holds only its bin folder, with only the tools asked for', () => {
    plantCanaries();
    const iso = open(createIsolatedEnv());
    expect(iso.env.PATH).toBe(iso.binDir);
    expect(statSync(iso.binDir).isDirectory()).toBe(true);
    expect(readdirSync(iso.binDir).sort()).toEqual(['git', 'node', 'sh']);
    const extra = open(createIsolatedEnv({ tools: ['ls'] }));
    expect(readdirSync(extra.binDir).sort()).toEqual(['git', 'ls', 'node', 'sh']);
  });

  it('cannot resolve orca-ide, orca or gh on its PATH', () => {
    const iso = open(createIsolatedEnv());
    for (const name of ['orca-ide', 'orca', 'gh']) {
      expect(resolvable(name, iso.env), name).toBe(false);
    }
    const found = spawnSync('sh', ['-c', 'command -v orca-ide orca gh'], {
      env: iso.env,
      encoding: 'utf8',
    });
    expect(found.stdout).toBe('');
  });

  it('keeps ORCA_CLI_COMMAND unset when Orca is absent', () => {
    plantCanaries();
    const cli: CliEnv = open(createCliEnv({ orca: 'absent' }));
    expect(cli.env).not.toHaveProperty('ORCA_CLI_COMMAND');
  });

  it('points ORCA_CLI_COMMAND to a logging fake Orca outside the PATH', () => {
    const cli = open(createCliEnv({ orca: 'fake' }));
    const command = cli.env.ORCA_CLI_COMMAND;
    expect(command).toBeTruthy();
    expect(existsSync(command as string)).toBe(true);
    expect(path.dirname(command as string)).not.toBe(cli.binDir);
    expect(resolvable('orca-ide', cli.env)).toBe(false);

    const status = spawnSync(command as string, ['status'], { env: cli.env, encoding: 'utf8' });
    expect(status.status).toBe(0);
    const install = spawnSync(command as string, ['plugin', 'install', '/tmp/x'], {
      env: cli.env,
      encoding: 'utf8',
    });
    expect(install.status).toBe(3);
    expect(install.stdout).toContain('approval_required');
    expect(cli.orcaCalls()).toEqual(['status', 'plugin install /tmp/x']);
  });
});
