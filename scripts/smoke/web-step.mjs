import net from 'node:net';
import { SmokeFailure, startAndWait } from './run.mjs';

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

/** Starts `board --web`, checks the page, an authorized and an unauthorized call, then stops it. */
export async function checkWebBoard(ctx, _lw) {
  const step = 'loomwork board --web';
  const port = await freePort();
  const pattern = new RegExp(`http://127\\.0\\.0\\.1:${port}/\\?token=([A-Za-z0-9_-]+)`);
  const server = startAndWait(
    step,
    'npx',
    ['--no-install', 'loomwork', 'board', '--web', '--no-open', '--port', String(port)],
    { cwd: ctx.project, env: ctx.sandbox.env, pattern },
  );
  try {
    const [url, token] = await server.ready;
    const page = await fetch(url);
    const html = await page.text();
    if (page.status !== 200 || !html.includes('<div id="app"')) {
      throw new SmokeFailure(step, `GET ${url}`, `status ${page.status}\n${html.slice(0, 300)}`);
    }
    const endpoint = `http://127.0.0.1:${port}/api/backlog.snapshot`;
    const post = (headers) =>
      fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: '{}',
      });
    const authorized = await post({ Authorization: `Bearer ${token}` });
    if (authorized.status !== 200) {
      throw new SmokeFailure(
        step,
        `POST ${endpoint}`,
        `status ${authorized.status}\n${await authorized.text()}`,
      );
    }
    const anonymous = await post({});
    if (anonymous.status !== 401) {
      throw new SmokeFailure(
        step,
        `POST ${endpoint} (no token)`,
        `expected 401, got ${anonymous.status}`,
      );
    }
  } finally {
    await server.stop();
  }
  return `web board served the page, answered with the token, refused without it (401) and stopped`;
}
