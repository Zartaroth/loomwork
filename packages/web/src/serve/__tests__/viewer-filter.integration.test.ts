import { afterEach, describe, expect, it } from 'vitest';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import {
  ALICE_TOKEN,
  CLIENT_TOKEN,
  HOOK_SECRET,
  addTicket,
  loginCookie,
  openSse,
  request,
  sha256Hex,
  snapshotFor,
  startFixture,
  waitFor,
  type ServeFixture,
} from './harness.ts';

let fixture: ServeFixture | null = null;

afterEach(async () => {
  await fixture?.cleanup();
  fixture = null;
});

const titles = (s: BacklogSnapshot): string[] => s.tickets.map((t) => t.frontmatter.title).sort();

describe('LW-0023 AC4: viewer filter', () => {
  it('limits the API to the viewer epics and leaves an unfiltered viewer with everything', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    const all = await snapshotFor(port, await loginCookie(port, ALICE_TOKEN));
    expect(titles(all)).toEqual(['Api ticket', 'Loose ticket', 'Web ticket']);

    const client = await snapshotFor(port, await loginCookie(port, CLIENT_TOKEN));
    expect(titles(client)).toEqual(['Api ticket']);
    expect((client.epics ?? []).map((e) => e.id)).toEqual(['EPIC-01']);
    expect(client.backlogDir).toBeNull();
    expect(client.tickets.every((t) => t.permissions.edit === false)).toBe(true);
    expect(client.tickets.every((t) => t.allowedTransitions.every((x) => !x.allowed))).toBe(true);
  });

  it('limits the API to the viewer areas', async () => {
    const areaViewers = `webonly:${sha256Hex('web-token-0123456789')}:areas=web`;
    fixture = await startFixture({ viewersText: areaViewers });
    const { port } = fixture.server;
    const snap = await snapshotFor(port, await loginCookie(port, 'web-token-0123456789'));
    expect(titles(snap)).toEqual(['Loose ticket', 'Web ticket']);
  });

  it('sends each SSE client only its own tickets', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const aliceSse = await openSse(port, await loginCookie(port, ALICE_TOKEN));
    const clientSse = await openSse(port, await loginCookie(port, CLIENT_TOKEN));
    try {
      await addTicket(fixture.ownerService, 'Second api ticket', ['core'], 'EPIC-01');
      await request({
        port,
        method: 'POST',
        path: '/hooks/refresh',
        headers: { Authorization: `Bearer ${HOOK_SECRET}` },
      });
      await waitFor(
        () =>
          aliceSse.events.some((e) => e.event === 'backlog.updated') &&
          clientSse.events.some((e) => e.event === 'backlog.updated'),
      );
      const alice = JSON.parse(aliceSse.events.at(-1)!.data) as BacklogSnapshot;
      const client = JSON.parse(clientSse.events.at(-1)!.data) as BacklogSnapshot;
      expect(titles(alice)).toHaveLength(4);
      expect(titles(client)).toEqual(['Api ticket', 'Second api ticket']);
      expect(clientSse.events.map((e) => e.data).join('')).not.toContain('Web ticket');
    } finally {
      aliceSse.close();
      clientSse.close();
    }
  });
});
