import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http, { type IncomingHttpHeaders } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { BacklogService } from '@loomwork/core';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import { createTempBacklogRepo, createValidSpec } from '../../test-support/index.ts';
import { startServeBoardServer, type ServeBoardServer, type ServeBoardOptions } from '../index.ts';

export const SECRET = 'test-secret-test-secret-test-secret-0123456789';
export const HOOK_SECRET = 'hook-secret-for-tests';
export const ALICE_TOKEN = 'alice-token-0123456789abcdef';
export const CLIENT_TOKEN = 'client-token-0123456789abcdef';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export const VIEWERS_TEXT = [
  `alice:${sha256Hex(ALICE_TOKEN)}`,
  `client:${sha256Hex(CLIENT_TOKEN)}:epics=EPIC-01`,
].join('\n');

export interface HttpResult {
  status: number;
  headers: IncomingHttpHeaders;
  body: string;
}

export function request(options: {
  port: number;
  method: string;
  path: string;
  headers?: Record<string, string>;
  body?: string;
  host?: string;
}): Promise<HttpResult> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: { ...(options.host ? { Host: options.host } : {}), ...options.headers },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () =>
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

export function cookieFrom(res: HttpResult): string {
  const raw = res.headers['set-cookie'] ?? [];
  const first = raw[0] ?? '';
  return first.split(';')[0] ?? '';
}

export async function login(port: number, token: string): Promise<HttpResult> {
  return request({
    port,
    method: 'POST',
    path: '/login',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `token=${encodeURIComponent(token)}`,
  });
}

export async function loginCookie(port: number, token: string): Promise<string> {
  const res = await login(port, token);
  const cookie = cookieFrom(res);
  if (!cookie) {
    throw new Error(`login failed: ${res.status}`);
  }
  return cookie;
}

export function rpc(
  port: number,
  cookie: string,
  method: string,
  body = '{}',
): Promise<HttpResult> {
  return request({
    port,
    method: 'POST',
    path: `/api/${method}`,
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body,
  });
}

export async function snapshotFor(port: number, cookie: string): Promise<BacklogSnapshot> {
  const res = await rpc(port, cookie, 'backlog.snapshot');
  if (res.status !== 200) {
    throw new Error(`snapshot failed: ${res.status}`);
  }
  return JSON.parse(res.body) as BacklogSnapshot;
}

export interface SseEvent {
  event: string;
  data: string;
}

export function openSse(
  port: number,
  cookie: string,
): Promise<{ events: SseEvent[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const events: SseEvent[] = [];
    let buffer = '';
    const req = http.get(
      { host: '127.0.0.1', port, path: '/api/events', headers: { Cookie: cookie } },
      (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Unexpected SSE status: ${res.statusCode}`));
          return;
        }
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          buffer += chunk;
          const blocks = buffer.split('\n\n');
          buffer = blocks.pop() ?? '';
          for (const block of blocks) {
            let event = 'message';
            const data: string[] = [];
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) event = line.slice(6).trim();
              else if (line.startsWith('data:')) data.push(line.slice(5).trim());
            }
            if (data.length > 0) events.push({ event, data: data.join('\n') });
          }
        });
        resolve({
          events,
          close: () => {
            res.destroy();
            req.destroy();
          },
        });
      },
    );
    req.on('error', reject);
  });
}

export async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('waitFor timed out');
    }
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
}

export async function addTicket(
  service: BacklogService,
  title: string,
  area: string[],
  epic?: string,
): Promise<string> {
  const created = await service.create({
    title,
    type: 'feature',
    phase: 0,
    area,
    role: 'builder',
    size: 'M',
    priority: 'alta',
    deps: [],
    branch: null,
    spec: createValidSpec(title),
    body: createValidSpec(title),
  });
  const id = created.ticket.frontmatter.id;
  if (epic) {
    await service.edit(id, { epic: epic as never });
  }
  return id;
}

export interface ServeFixture {
  server: ServeBoardServer;
  repoDir: string;
  backlogDir: string;
  ownerService: BacklogService;
  cacheDir: string;
  cleanup: () => Promise<void>;
}

/** A source repo with its `loomwork` branch (EPIC-01 with api, EPIC-02 with web) and a running server. */
export async function startFixture(
  overrides: Partial<ServeBoardOptions> = {},
): Promise<ServeFixture> {
  const repo = await createTempBacklogRepo();
  await repo.ownerService.createEpic({ title: 'First epic' });
  await repo.ownerService.createEpic({ title: 'Second epic' });
  await addTicket(repo.ownerService, 'Api ticket', ['core'], 'EPIC-01');
  await addTicket(repo.ownerService, 'Web ticket', ['web'], 'EPIC-02');
  await addTicket(repo.ownerService, 'Loose ticket', ['web']);

  const cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-serve-cache-'));
  const server = await startServeBoardServer({
    source: repo.repoDir,
    cacheDir,
    port: 0,
    host: '127.0.0.1',
    refreshSeconds: 0,
    viewersText: VIEWERS_TEXT,
    secret: SECRET,
    hookSecret: HOOK_SECRET,
    ...overrides,
  });
  return {
    server,
    repoDir: repo.repoDir,
    backlogDir: repo.backlogDir,
    ownerService: repo.ownerService,
    cacheDir,
    cleanup: async () => {
      await server.close();
      await repo.cleanup();
      await fs.rm(cacheDir, { recursive: true, force: true });
    },
  };
}
