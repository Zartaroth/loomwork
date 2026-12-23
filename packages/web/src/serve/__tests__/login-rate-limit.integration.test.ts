import { afterEach, describe, expect, it } from 'vitest';
import { ALICE_TOKEN, login, request, startFixture, type ServeFixture } from './harness.ts';

let fixture: ServeFixture | null = null;

afterEach(async () => {
  await fixture?.cleanup();
  fixture = null;
});

function failedLogin(port: number, forwardedFor?: string) {
  return request({
    port,
    method: 'POST',
    path: '/login',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      ...(forwardedFor ? { 'X-Forwarded-For': forwardedFor } : {}),
    },
    body: 'token=wrong-token',
  });
}

async function fail(port: number, times: number, forwardedFor?: string): Promise<number[]> {
  const statuses: number[] = [];
  for (let i = 0; i < times; i += 1) {
    statuses.push((await failedLogin(port, forwardedFor)).status);
  }
  return statuses;
}

describe('LW-0046 AC2: login rate limit', () => {
  it('answers 429 with Retry-After on the 11th failed login from one address', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    expect(await fail(port, 10)).toEqual(Array<number>(10).fill(401));
    const blocked = await failedLogin(port);
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

    // Even the right token waits: the block does not leak whether a guess was right.
    expect((await login(port, ALICE_TOKEN)).status).toBe(429);
  });

  it('lets the window expire', async () => {
    let now = 1_000_000;
    fixture = await startFixture({ now: () => now });
    const { port } = fixture.server;

    await fail(port, 10);
    expect((await failedLogin(port)).status).toBe(429);
    now += 10 * 60 * 1000 + 1;
    expect((await failedLogin(port)).status).toBe(401);
  });

  it('ignores X-Forwarded-For without --trust-proxy', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    await fail(port, 10, '203.0.113.1');
    expect((await failedLogin(port, '203.0.113.2')).status).toBe(429);
  });

  it('counts each forwarded address on its own with --trust-proxy', async () => {
    fixture = await startFixture({ trustProxy: true });
    const { port } = fixture.server;

    await fail(port, 10, '203.0.113.1');
    expect((await failedLogin(port, '203.0.113.1')).status).toBe(429);
    expect((await failedLogin(port, '203.0.113.2')).status).toBe(401);
    // The last hop is the one the proxy appended; earlier ones are client-supplied.
    expect((await failedLogin(port, '198.51.100.9, 203.0.113.1')).status).toBe(429);
  });

  it('does not count a good login against the limit', async () => {
    fixture = await startFixture();
    const { port } = fixture.server;

    await fail(port, 9);
    for (let i = 0; i < 3; i += 1) {
      expect((await login(port, ALICE_TOKEN)).status).toBe(303);
    }
    expect((await failedLogin(port)).status).toBe(401);
  });
});
