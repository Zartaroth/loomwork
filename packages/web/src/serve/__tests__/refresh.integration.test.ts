import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import {
  ALICE_TOKEN,
  HOOK_SECRET,
  addTicket,
  loginCookie,
  openSse,
  request,
  snapshotFor,
  startFixture,
  waitFor,
  type ServeFixture,
} from './harness.ts';

const execFileAsync = promisify(execFile);
let fixture: ServeFixture | null = null;

afterEach(async () => {
  await fixture?.cleanup();
  fixture = null;
});

async function sourceHead(dir: string): Promise<string> {
  const { stdout } = await execFileAsync('git', ['rev-parse', 'loomwork'], { cwd: dir });
  return stdout.trim();
}

describe('LW-0023 AC3: source refresh', () => {
  it('rejects the hook without the secret or with a wrong one', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    expect((await request({ port, method: 'POST', path: '/hooks/refresh' })).status).toBe(401);
    expect(
      (
        await request({
          port,
          method: 'POST',
          path: '/hooks/refresh',
          headers: { Authorization: 'Bearer wrong' },
        })
      ).status,
    ).toBe(401);
  });

  it('pulls new commits on the hook and emits backlog.updated; the source is never written', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);
    expect((await snapshotFor(port, cookie)).tickets).toHaveLength(3);

    const sse = await openSse(port, cookie);
    try {
      await addTicket(fixture.ownerService, 'Pushed later', ['web']);
      const headBefore = await sourceHead(fixture.repoDir);

      const hook = await request({
        port,
        method: 'POST',
        path: '/hooks/refresh',
        headers: { Authorization: `Bearer ${HOOK_SECRET}` },
      });
      expect(hook.status).toBe(200);
      expect(JSON.parse(hook.body)).toMatchObject({ ok: true, changed: true });

      await waitFor(() => sse.events.some((e) => e.event === 'backlog.updated'));
      const updated = JSON.parse(
        sse.events.find((e) => e.event === 'backlog.updated')!.data,
      ) as BacklogSnapshot;
      expect(updated.tickets).toHaveLength(4);
      expect((await snapshotFor(port, cookie)).tickets).toHaveLength(4);
      expect(await sourceHead(fixture.repoDir)).toBe(headBefore);

      const again = await request({
        port,
        method: 'POST',
        path: '/hooks/refresh',
        headers: { Authorization: `Bearer ${HOOK_SECRET}` },
      });
      expect(JSON.parse(again.body)).toMatchObject({ ok: true, changed: false });
      expect(sse.events.filter((e) => e.event === 'backlog.updated')).toHaveLength(1);
    } finally {
      sse.close();
    }
  });

  it('refreshes on the interval', async () => {
    fixture = await startFixture({ refreshSeconds: 0.2 });
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);
    const sse = await openSse(port, cookie);
    try {
      await addTicket(fixture.ownerService, 'Picked by interval', ['web']);
      await waitFor(() => sse.events.some((e) => e.event === 'backlog.updated'));
      expect((await snapshotFor(port, cookie)).tickets).toHaveLength(4);
    } finally {
      sse.close();
    }
  });
});
