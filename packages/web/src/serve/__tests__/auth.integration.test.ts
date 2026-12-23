import { afterEach, describe, expect, it } from 'vitest';
import {
  ALICE_TOKEN,
  SECRET,
  cookieFrom,
  login,
  loginCookie,
  request,
  rpc,
  startFixture,
  type ServeFixture,
} from './harness.ts';

let fixture: ServeFixture | null = null;

afterEach(async () => {
  await fixture?.cleanup();
  fixture = null;
});

describe('LW-0023 AC2: sign-in', () => {
  it('redirects pages to /login and answers 401 to the API and SSE without a cookie', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    const page = await request({ port, method: 'GET', path: '/' });
    expect(page.status).toBe(302);
    expect(page.headers.location).toBe('/login');

    expect((await rpc(port, '', 'backlog.snapshot')).status).toBe(401);
    expect((await request({ port, method: 'GET', path: '/api/events' })).status).toBe(401);

    const form = await request({ port, method: 'GET', path: '/login' });
    expect(form.status).toBe(200);
    expect(form.body).toContain('name="token"');
  });

  it('rejects a wrong token and sets a signed cookie with the required attributes for a good one', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    const bad = await login(port, 'not-a-viewer-token');
    expect(bad.status).toBe(401);
    expect(bad.headers['set-cookie']).toBeUndefined();

    const good = await login(port, ALICE_TOKEN);
    expect([200, 302, 303]).toContain(good.status);
    const setCookie = good.headers['set-cookie']?.[0] ?? '';
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');
    expect(setCookie).toContain('Path=/');
    expect(setCookie).toMatch(/Max-Age=43200/);

    const cookie = cookieFrom(good);
    expect((await rpc(port, cookie, 'backlog.snapshot')).status).toBe(200);
    expect(
      (await request({ port, method: 'GET', path: '/', headers: { Cookie: cookie } })).status,
    ).toBe(200);
  });

  it('rejects a tampered cookie, a cookie signed with another secret and an expired cookie', async () => {
    let now = Date.now();
    fixture = await startFixture({ sessionHours: 1, now: () => now });
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);

    const [name, value] = cookie.split('=') as [string, string];
    const [payload, signature] = value.split('.') as [string, string];
    const flipped = `${signature.slice(0, -2)}${signature.endsWith('AA') ? 'BB' : 'AA'}`;
    expect((await rpc(port, `${name}=${payload}.${flipped}`, 'backlog.snapshot')).status).toBe(401);

    const forgedPayload = Buffer.from(
      JSON.stringify({ v: 'alice', exp: now + 10_000_000 }),
    ).toString('base64url');
    expect(
      (await rpc(port, `${name}=${forgedPayload}.${signature}`, 'backlog.snapshot')).status,
    ).toBe(401);
    expect((await rpc(port, `${name}=garbage`, 'backlog.snapshot')).status).toBe(401);

    expect((await rpc(port, cookie, 'backlog.snapshot')).status).toBe(200);
    now += 61 * 60 * 1000;
    expect((await rpc(port, cookie, 'backlog.snapshot')).status).toBe(401);
    expect(
      (await request({ port, method: 'GET', path: '/', headers: { Cookie: cookie } })).status,
    ).toBe(302);
  });

  it('clears the cookie on logout', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;
    const cookie = await loginCookie(port, ALICE_TOKEN);
    const out = await request({
      port,
      method: 'POST',
      path: '/logout',
      headers: { Cookie: cookie },
    });
    expect([200, 302, 303]).toContain(out.status);
    const cleared = out.headers['set-cookie']?.[0] ?? '';
    expect(cleared).toMatch(/Max-Age=0/);
    expect(cleared).toContain('HttpOnly');
  });

  it('refuses to start without a secret of at least 32 bytes', async () => {
    await expect(startFixture({ secret: 'too-short' })).rejects.toThrow(/LOOMWORK_BOARD_SECRET/);
    expect(SECRET.length).toBeGreaterThanOrEqual(32);
  });
});
