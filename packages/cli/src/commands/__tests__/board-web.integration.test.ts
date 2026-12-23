import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

const execFileAsync = promisify(execFile);
const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const BIN_PATH = path.join(CLI_ROOT, 'dist/loomwork.mjs');

const tempDirs: string[] = [];

afterEach(async () => {
  await Promise.all(tempDirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

function allocateFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not allocate port')));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
    srv.on('error', reject);
  });
}

async function makeTempBacklogRepo(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'lw-board-web-cli-'));
  tempDirs.push(dir);
  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.name', 'Test User'], { cwd: dir });
  await execFileAsync('git', ['config', 'user.email', 'test@loomwork.local'], { cwd: dir });
  await fs.writeFile(path.join(dir, 'README.md'), '# CLI Web Board Repo\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: dir });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: dir });

  const env = cleanEnv(dir);
  await execFileAsync(process.execPath, [BIN_PATH, 'init', '--prefix', 'LW', '--areas', 'web'], {
    cwd: dir,
    env,
  });
  return dir;
}

function cleanEnv(cwd: string): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    INIT_CWD: cwd,
    BACKLOG_DISABLE_SYNC: '1',
    BACKLOG_DISABLE_PUSH: '1',
  };
  for (const key of [
    'ORCA_AGENT_SESSION_ID',
    'ORCA_TERMINAL_HANDLE',
    'VITEST',
    'LOOMWORK_ROLE',
    'LOOMWORK_TIER',
  ]) {
    delete env[key];
  }
  return env;
}

describe('AC5: loomwork board --web CLI command', () => {
  it('AC5: loomwork board --web --no-open --port <n> prints a http://127.0.0.1:<n>/?token= URL and serves the board', async () => {
    const repoDir = await makeTempBacklogRepo();
    const port = await allocateFreePort();

    const child = spawn(
      process.execPath,
      [BIN_PATH, 'board', '--web', '--no-open', '--port', String(port)],
      {
        cwd: repoDir,
        env: cleanEnv(repoDir),
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );

    try {
      const urlMatch = await new Promise<{ url: string; token: string }>((resolve, reject) => {
        let stdout = '';
        let stderr = '';
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for board URL. stdout=${stdout} stderr=${stderr}`));
        }, 10_000);

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => {
          stdout += chunk;
          const pattern = new RegExp(`http://127\\.0\\.0\\.1:${port}/\\?token=([a-zA-Z0-9_-]+)`);
          const match = pattern.exec(stdout);
          if (match?.[1]) {
            clearTimeout(timer);
            resolve({ url: match[0], token: match[1] });
          }
        });
        child.stderr.on('data', (chunk: string) => {
          stderr += chunk;
        });
        child.on('exit', (code) => {
          clearTimeout(timer);
          reject(new Error(`CLI exited early (${code}). stdout=${stdout} stderr=${stderr}`));
        });
      });

      const pageRes = await fetch(urlMatch.url);
      expect(pageRes.status).toBe(200);
      const html = await pageRes.text();
      expect(html).toContain('<!doctype html>');
      expect(html).toContain('<div id="app"');

      const snapRes = await fetch(`http://127.0.0.1:${port}/api/backlog.snapshot`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${urlMatch.token}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      expect(snapRes.status).toBe(200);
      const snapshot = (await snapRes.json()) as { status: string; actor: { role: string } };
      expect(snapshot.status).toBe('ready');
      expect(snapshot.actor.role).toBe('owner');
    } finally {
      if (child.exitCode === null) {
        const exited = new Promise<number | null>((resolve) => {
          child.once('exit', (code) => resolve(code));
        });
        child.kill('SIGINT');
        const exitCode = await exited;
        expect(exitCode).toBe(0);
      }
    }
  }, 20_000);
});
