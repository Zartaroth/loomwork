import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { BACKLOG_MUTATION_METHODS } from '@loomwork/board-ui/backend';
import {
  ALICE_TOKEN,
  loginCookie,
  request,
  rpc,
  startFixture,
  type ServeFixture,
} from './harness.ts';

const execFileAsync = promisify(execFile);
let fixture: ServeFixture | null = null;

afterEach(async () => {
  await fixture?.cleanup();
  fixture = null;
});

describe('LW-0023 AC1: read-only surface', () => {
  it('answers 405 to every write method, 200 to every read method, and serves the read-only flag', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);

    for (const method of BACKLOG_MUTATION_METHODS) {
      const res = await rpc(port, cookie, method, JSON.stringify({ id: 'LW-0001', to: 'ready' }));
      expect(res.status, method).toBe(405);
    }

    for (const method of [
      'backlog.snapshot',
      'backlog.refresh',
      'backlog.getUiState',
      'backlog.setUiState',
      'backlog.selectTicket',
    ]) {
      const res = await rpc(port, cookie, method, JSON.stringify({ ticketId: 'LW-0001' }));
      expect(res.status, method).toBe(200);
    }

    expect((await rpc(port, cookie, 'backlog.unknown')).status).toBe(404);

    const page = await request({ port, method: 'GET', path: '/', headers: { Cookie: cookie } });
    expect(page.status).toBe(200);
    expect(page.headers['content-type']).toContain('text/html');
    expect(page.body).toContain('<div id="app"');
    expect(page.body).toContain('<meta name="loomwork-board-mode" content="read-only"');
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.headers['x-content-type-options']).toBe('nosniff');
  });

  it('accepts any Host header (a TLS proxy forwards its own)', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const res = await request({ port, method: 'GET', path: '/login', host: 'board.example.com' });
    expect(res.status).toBe(200);
  });

  it('writes nothing to disk: the cache clone stays clean after UI-state calls and rejected writes', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);

    await rpc(port, cookie, 'backlog.setUiState', JSON.stringify({ discardedExpanded: true }));
    await rpc(port, cookie, 'backlog.selectTicket', JSON.stringify({ ticketId: 'LW-0001' }));
    await rpc(port, cookie, 'backlog.move', JSON.stringify({ id: 'LW-0001', to: 'ready' }));
    await rpc(port, cookie, 'backlog.snapshot');

    const status = await execFileAsync('git', ['status', '--porcelain', '--ignored'], {
      cwd: fixture.server.backlogDir,
    });
    expect(status.stdout.trim()).toBe('');
    const sourceLog = await execFileAsync('git', ['log', '--oneline', 'loomwork'], {
      cwd: fixture.repoDir,
    });
    expect(sourceLog.stdout).not.toContain('move');
  });

  it('keeps the UI state in memory per session', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);
    await rpc(port, cookie, 'backlog.setUiState', JSON.stringify({ discardedExpanded: true }));
    const res = await rpc(port, cookie, 'backlog.getUiState');
    expect(JSON.parse(res.body)).toMatchObject({ discardedExpanded: true });
  });
});
