import { createHash } from 'node:crypto';
import http, { type IncomingHttpHeaders } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { WEB_BOARD_HTML } from '../../page/index.ts';
import { startWebBoardServer } from '../../index.ts';
import { createTempBacklogRepo } from '../../test-support/index.ts';

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    await cleanups.pop()?.();
  }
});

function get(
  port: number,
  path: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port, path, headers }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        }),
      );
    });
    req.on('error', reject);
  });
}

async function startLocal() {
  const repo = await createTempBacklogRepo();
  cleanups.push(repo.cleanup);
  const server = await startWebBoardServer({ cwd: repo.repoDir });
  cleanups.push(() => server.close());
  return server;
}

describe('LW-0046 AC1: local board CSP and security headers', () => {
  it('sends the CSP of the page, with its inline script hashed, and the security headers', async () => {
    const server = await startLocal();
    const res = await get(server.port, `/?token=${server.token}`);

    expect(res.status).toBe(200);
    const script = /<script>([\s\S]*?)<\/script>/.exec(WEB_BOARD_HTML)?.[1] ?? '';
    const hash = createHash('sha256').update(script, 'utf8').digest('base64');
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain(`script-src 'sha256-${hash}'`);
    expect(csp).toContain("connect-src 'self'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
  });

  it('also covers the API answers and the event stream', async () => {
    const server = await startLocal();

    const denied = await get(server.port, '/api/nothing');
    expect(denied.status).toBe(401);
    expect(denied.headers['content-security-policy']).toContain("default-src 'none'");
    expect(denied.headers['x-frame-options']).toBe('DENY');

    const stream = await new Promise<IncomingHttpHeaders>((resolve, reject) => {
      const req = http.get(
        `http://127.0.0.1:${server.port}/api/events?token=${server.token}`,
        (res) => {
          resolve(res.headers);
          res.destroy();
          req.destroy();
        },
      );
      req.on('error', reject);
    });
    expect(stream['content-type']).toContain('text/event-stream');
    expect(stream['content-security-policy']).toContain("default-src 'none'");
  });
});
