import { execFile } from 'node:child_process';
import http, { type IncomingHttpHeaders } from 'node:http';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import type { BacklogSnapshot, BoardMutationResponse } from '@loomwork/board-ui';
import { startWebBoardServer } from '../../index.ts';
import { createTempBacklogRepo, createValidSpec } from '../../test-support/index.ts';

const execFileAsync = promisify(execFile);

const cleanups: Array<() => Promise<void>> = [];

afterEach(async () => {
  while (cleanups.length > 0) {
    const fn = cleanups.pop();
    if (fn) {
      await fn();
    }
  }
});

function rawHttpRequest(options: {
  host?: string;
  port: number;
  method: 'GET' | 'POST';
  path: string;
  headers?: Record<string, string>;
  body?: string;
}): Promise<{ status: number; headers: IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: options.host ?? '127.0.0.1',
        port: options.port,
        method: options.method,
        path: options.path,
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            headers: res.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

interface ParsedSseEvent {
  event: string;
  data: string;
}

function openSseStream(url: string): Promise<{ events: ParsedSseEvent[]; close: () => void }> {
  return new Promise((resolve, reject) => {
    const events: ParsedSseEvent[] = [];
    let buffer = '';
    const req = http.get(url, (res) => {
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
          let eventName = 'message';
          const dataLines: string[] = [];
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice('event:'.length).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice('data:'.length).trim());
            }
          }
          if (dataLines.length > 0) {
            events.push({ event: eventName, data: dataLines.join('\n') });
          }
        }
      });
      resolve({
        events,
        close: () => {
          res.destroy();
          req.destroy();
        },
      });
    });
    req.on('error', reject);
  });
}

describe('LW-0013 web server acceptance criteria', () => {
  it('AC1: answers 401 without token, 403 on foreign Host, serves page and snapshot with token, and binds 127.0.0.1 only', async () => {
    const repo = await createTempBacklogRepo();
    cleanups.push(repo.cleanup);

    await repo.ownerService.create({
      title: 'Web board smoke ticket',
      type: 'feature',
      phase: 0,
      area: ['web'],
      role: 'builder',
      size: 'M',
      priority: 'alta',
      deps: [],
      branch: null,
      spec: createValidSpec('First ticket'),
      body: createValidSpec('First ticket'),
    });

    const server = await startWebBoardServer({ cwd: repo.repoDir });
    cleanups.push(() => server.close());

    expect(server.host).toBe('127.0.0.1');
    expect(server.port).toBeGreaterThan(0);
    expect(server.address).toEqual({ address: '127.0.0.1', family: 'IPv4', port: server.port });
    expect(server.url).toBe(`http://127.0.0.1:${server.port}/?token=${server.token}`);

    const noTokenPage = await rawHttpRequest({
      port: server.port,
      method: 'GET',
      path: '/',
    });
    expect(noTokenPage.status).toBe(401);

    const noTokenApi = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.snapshot',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    expect(noTokenApi.status).toBe(401);

    const noTokenEvents = await rawHttpRequest({
      port: server.port,
      method: 'GET',
      path: '/api/events',
    });
    expect(noTokenEvents.status).toBe(401);

    const foreignHostPage = await rawHttpRequest({
      port: server.port,
      method: 'GET',
      path: `/?token=${server.token}`,
      headers: { Host: `evil.example:${server.port}` },
    });
    expect(foreignHostPage.status).toBe(403);

    const foreignHostApi = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.snapshot',
      headers: {
        Host: `evil.example:${server.port}`,
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    expect(foreignHostApi.status).toBe(403);

    const localhostPage = await rawHttpRequest({
      port: server.port,
      method: 'GET',
      path: `/?token=${server.token}`,
      headers: { Host: `localhost:${server.port}` },
    });
    expect(localhostPage.status).toBe(200);

    const validPage = await rawHttpRequest({
      port: server.port,
      method: 'GET',
      path: `/?token=${server.token}`,
    });
    expect(validPage.status).toBe(200);
    expect(validPage.headers['content-type']).toContain('text/html');
    expect(validPage.body).toContain('<!doctype html>');
    expect(validPage.body).toContain('<div id="app"');

    const snapshotRes = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.snapshot',
      headers: {
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    expect(snapshotRes.status).toBe(200);
    const snapshot = JSON.parse(snapshotRes.body) as BacklogSnapshot;
    expect(snapshot.status).toBe('ready');
    expect(snapshot.actor.role).toBe('owner');
    expect(snapshot.tickets).toHaveLength(1);
    expect(snapshot.tickets[0]?.frontmatter.id).toBe('LW-0001');
  });

  it('AC2: POST /api/backlog.move moves as owner and commits, and forbidden transition returns 200 with plugin error shape', async () => {
    const repo = await createTempBacklogRepo();
    cleanups.push(repo.cleanup);

    await repo.ownerService.create({
      title: 'Parent ticket',
      type: 'feature',
      phase: 0,
      area: ['web'],
      role: 'builder',
      size: 'M',
      priority: 'alta',
      deps: [],
      branch: null,
      spec: createValidSpec('Parent ticket'),
      body: createValidSpec('Parent ticket'),
    });
    await repo.ownerService.create({
      title: 'Dependent ticket',
      type: 'feature',
      phase: 0,
      area: ['web'],
      role: 'builder',
      size: 'M',
      priority: 'media',
      deps: ['LW-0001'],
      branch: null,
      spec: createValidSpec('Dependent ticket'),
      body: createValidSpec('Dependent ticket'),
    });

    const server = await startWebBoardServer({ cwd: repo.repoDir });
    cleanups.push(() => server.close());

    const forbiddenRes = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.move',
      headers: {
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: 'LW-0002', to: 'ready' }),
    });
    expect(forbiddenRes.status).toBe(200);
    const forbiddenJson = JSON.parse(forbiddenRes.body) as BoardMutationResponse;
    expect(forbiddenJson.ok).toBe(false);
    expect(forbiddenJson.errorCode).toBe('DEPENDENCY_NOT_MET');
    expect(forbiddenJson.errorMessage).toContain('LW-0001');

    const malformedRes = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.move',
      headers: {
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: '{not-valid-json',
    });
    expect(malformedRes.status).toBe(400);

    const unknownRes = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.unknownMethod',
      headers: {
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: '{}',
    });
    expect(unknownRes.status).toBe(404);

    const allowedRes = await rawHttpRequest({
      port: server.port,
      method: 'POST',
      path: '/api/backlog.move',
      headers: {
        Authorization: `Bearer ${server.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ id: 'LW-0001', to: 'ready' }),
    });
    expect(allowedRes.status).toBe(200);
    const allowedJson = JSON.parse(allowedRes.body) as BoardMutationResponse;
    expect(allowedJson.ok).toBe(true);
    const movedCard = allowedJson.snapshot?.tickets.find((t) => t.frontmatter.id === 'LW-0001');
    expect(movedCard?.frontmatter.status).toBe('ready');

    const { stdout: gitStatus } = await execFileAsync('git', ['status', '--short'], {
      cwd: repo.backlogDir,
    });
    expect(gitStatus.trim()).toBe('');

    const ticket = await repo.ownerService.show('LW-0001');
    expect(ticket.frontmatter.status).toBe('ready');
    const lastHistory = ticket.frontmatter.history.at(-1);
    expect(lastHistory?.by).toBe('owner');
    expect(lastHistory?.to).toBe('ready');
  });

  it('AC3: writing to .loomwork/ produces one backlog.updated SSE event after debounce', async () => {
    const repo = await createTempBacklogRepo();
    cleanups.push(repo.cleanup);

    const server = await startWebBoardServer({ cwd: repo.repoDir });
    cleanups.push(() => server.close());

    const sse = await openSseStream(
      `http://127.0.0.1:${server.port}/api/events?token=${server.token}`,
    );
    cleanups.push(async () => {
      sse.close();
    });

    await repo.ownerService.create({
      title: 'External CLI write',
      type: 'feature',
      phase: 0,
      area: ['web'],
      role: 'builder',
      size: 'S',
      priority: 'alta',
      deps: [],
      branch: null,
      spec: createValidSpec('External write'),
      body: createValidSpec('External write'),
    });

    await new Promise((resolve) => setTimeout(resolve, 450));

    const updatedEvents = sse.events.filter((e) => e.event === 'backlog.updated');
    expect(updatedEvents).toHaveLength(1);
    const snapshot = JSON.parse(updatedEvents[0]!.data) as BacklogSnapshot;
    expect(snapshot.status).toBe('ready');
    expect(snapshot.tickets.some((t) => t.frontmatter.id === 'LW-0001')).toBe(true);
  });
});
