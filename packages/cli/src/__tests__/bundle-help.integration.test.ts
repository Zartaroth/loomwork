import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

describe('AC1: loomwork binary bundle, version, grouped help, bundle:check, agents', () => {
  it('AC1: built dist/loomwork.mjs runs under plain node, prints version and grouped help, and passes bundle:check', async () => {
    expect(existsSync(BIN_PATH)).toBe(true);
    const content = await fs.readFile(BIN_PATH, 'utf8');
    expect(content.startsWith('#!/usr/bin/env node\n')).toBe(true);

    const pkgRaw = await fs.readFile(path.join(CLI_ROOT, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgRaw) as { version: string };

    const versionRes = await execFileAsync(process.execPath, [BIN_PATH, '--version'], {
      encoding: 'utf8',
    });
    expect(versionRes.stdout.trim()).toBe(pkg.version);

    const helpRes = await execFileAsync(process.execPath, [BIN_PATH, '--help'], {
      encoding: 'utf8',
    });
    const help = helpRes.stdout;
    expect(help).toContain('Backlog');
    expect(help).toContain('Ticket workflow');
    expect(help).toContain('Tests');
    expect(help).toContain('Epics');
    expect(help).toContain('Sync');
    expect(help).toContain('Diagnostics');
    expect(help).toContain('brief');
    expect(help).toContain('as');
    expect(help).toContain('config');
    expect(help).toContain('epic');
    expect(help).toContain('verify');

    const bundleCheckRes = await execFileAsync('pnpm', ['--filter', 'loomwork', 'bundle:check'], {
      cwd: path.resolve(CLI_ROOT, '../..'),
      encoding: 'utf8',
    });
    expect(bundleCheckRes.stderr.trim()).toBe('$ node scripts/check-bundle.mjs');
  });

  it('AC1b: agents exposes sync and check and orca exposes package', async () => {
    const agentsRes = await execFileAsync(process.execPath, [BIN_PATH, 'agents', '--help'], {
      encoding: 'utf8',
    });
    expect(agentsRes.stdout).toContain('sync');
    expect(agentsRes.stdout).toContain('check');

    const orcaRes = await execFileAsync(process.execPath, [BIN_PATH, 'orca', '--help'], {
      encoding: 'utf8',
    });
    expect(orcaRes.stdout).toContain('package');
  });
});
