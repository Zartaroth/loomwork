import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import { createBacklogSnapshot } from '@loomwork/board-ui/backend';
import type { BacklogSnapshot } from '@loomwork/board-ui';
import { WEB_OWNER_ACTOR, sendJson } from '../server/api.ts';
import { extractHeaderToken, isValidToken } from '../server/security.ts';
import { SseHub } from '../server/sse.ts';
import { snapshotForViewer } from './filter.ts';
import { baseHeaders, readLoginToken, redirect, sendHtml } from './http.ts';
import { clientAddress, createLoginLimiter, type LoginRateLimit } from './rate-limit.ts';
import { renderLoginPage } from './login-page.ts';
import { buildServePage } from './page.ts';
import { createReadApi } from './read-api.ts';
import { assertSecret, createSessionManager } from './session.ts';
import { openBacklogSource } from './source.ts';
import { findViewerByToken, parseViewers, type Viewer } from './viewers.ts';

export interface ServeBoardOptions {
  /** Git URL or local path of the repository that holds the `loomwork` branch. */
  source: string;
  cacheDir?: string;
  host?: string;
  port?: number;
  /** Seconds between refreshes; 0 turns the interval off. Default 60. */
  refreshSeconds?: number;
  /** Viewer lines `name:sha256hex[:filter]`. */
  viewersText: string;
  /** Signs the session cookies (`LOOMWORK_BOARD_SECRET`): at least 32 bytes. */
  secret: string;
  /** Bearer token of `POST /hooks/refresh` (`LOOMWORK_BOARD_HOOK_SECRET`); no hook without it. */
  hookSecret?: string;
  sessionHours?: number;
  /** Count logins by the last `X-Forwarded-For` entry; only behind a proxy that sets it. */
  trustProxy?: boolean;
  /** Failed logins allowed per address and window (default 10 per 10 minutes). */
  loginRateLimit?: LoginRateLimit;
  now?: () => number;
  onError?: (error: unknown) => void;
}

export interface ServeBoardServer {
  readonly host: string;
  readonly port: number;
  readonly url: string;
  /** Folder of the clone the board reads. */
  readonly backlogDir: string;
  /** Fetches the source now; true (and a `backlog.updated` event) when the tree changed. */
  refresh(): Promise<boolean>;
  close(): Promise<void>;
}

const DEFAULT_REFRESH_SECONDS = 60;
const DEFAULT_SESSION_HOURS = 12;

/**
 * Starts the deployable read-only board: the local board's page and read API, behind viewer
 * tokens, over a clone of the `loomwork` branch that it keeps fresh and never writes to.
 */
export async function startServeBoardServer(options: ServeBoardOptions): Promise<ServeBoardServer> {
  const secret = assertSecret(options.secret);
  const viewers = parseViewers(options.viewersText);
  if (viewers.length === 0) {
    throw new Error('LOOMWORK_BOARD_VIEWERS (or --viewers-file) lists no viewer.');
  }
  const sessionHours = options.sessionHours ?? DEFAULT_SESSION_HOURS;
  if (!(sessionHours > 0)) {
    throw new Error('--session-hours must be greater than 0.');
  }
  const sessions = createSessionManager({
    secret,
    ttlMs: sessionHours * 3_600_000,
    now: options.now,
  });
  const page = buildServePage();
  const headers = baseHeaders(page.csp);
  const viewersByName = new Map<string, Viewer>(viewers.map((viewer) => [viewer.name, viewer]));
  const loginLimiter = createLoginLimiter(options.loginRateLimit, options.now);
  const onError = options.onError ?? (() => undefined);

  const source = await openBacklogSource({ source: options.source, cacheDir: options.cacheDir });
  const sseHub = new SseHub();

  const buildSnapshot = (): Promise<BacklogSnapshot> =>
    createBacklogSnapshot({
      location: { backlogDir: source.dir, mainWorktreeDir: null, source: 'workspace' },
      actor: WEB_OWNER_ACTOR,
    });
  const readApi = createReadApi(buildSnapshot);

  async function refresh(): Promise<boolean> {
    const changed = await source.refresh();
    if (changed) {
      const snapshot = await buildSnapshot();
      sseHub.broadcastEach('backlog.updated', (meta) =>
        snapshotForViewer(snapshot, meta as Viewer),
      );
    }
    return changed;
  }

  const viewerOf = (req: IncomingMessage): Viewer | null => {
    const name = sessions.verify(req.headers.cookie);
    return name ? (viewersByName.get(name) ?? null) : null;
  };

  const unauthorized = (res: ServerResponse): void =>
    sendJson(res, 401, { ok: false, errorCode: 'UNAUTHORIZED', errorMessage: 'Sign in required.' });

  async function handleLogin(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const client = clientAddress(req, options.trustProxy === true);
    const retryAfter = loginLimiter.retryAfterSeconds(client);
    if (retryAfter > 0) {
      sendHtml(res, 429, renderLoginPage(true), headers, { 'Retry-After': String(retryAfter) });
      return;
    }
    const token = await readLoginToken(req);
    const viewer = token ? findViewerByToken(viewers, token) : null;
    if (!viewer) {
      loginLimiter.recordFailure(client);
      sendHtml(res, 401, renderLoginPage(true), headers);
      return;
    }
    redirect(res, 303, '/', headers, { 'Set-Cookie': sessions.issue(viewer.name) });
  }

  async function handleHook(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (!options.hookSecret) {
      sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Route not found.' });
      return;
    }
    if (!isValidToken(extractHeaderToken(req.headers), options.hookSecret)) {
      unauthorized(res);
      return;
    }
    try {
      sendJson(res, 200, { ok: true, changed: await refresh() });
    } catch (error) {
      onError(error);
      sendJson(res, 502, {
        ok: false,
        errorCode: 'REFRESH_FAILED',
        errorMessage: 'Refresh failed.',
      });
    }
  }

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = req.method ?? 'GET';
    const url = new URL(req.url ?? '/', 'http://board.invalid');
    const pathname = url.pathname;

    if (pathname === '/login') {
      if (method === 'GET') {
        sendHtml(res, 200, renderLoginPage(false), headers);
        return;
      }
      if (method === 'POST') {
        await handleLogin(req, res);
        return;
      }
    }
    if (pathname === '/logout' && method === 'POST') {
      redirect(res, 303, '/login', headers, { 'Set-Cookie': sessions.clear() });
      return;
    }
    if (pathname === '/hooks/refresh' && method === 'POST') {
      await handleHook(req, res);
      return;
    }

    const viewer = viewerOf(req);
    if (method === 'GET' && (pathname === '/' || pathname === '/index.html')) {
      if (!viewer) {
        redirect(res, 302, '/login', headers);
        return;
      }
      sendHtml(res, 200, page.html, headers);
      return;
    }
    if (!viewer) {
      unauthorized(res);
      return;
    }
    if (method === 'GET' && pathname === '/api/events') {
      sseHub.addClient(req, res, viewer);
      return;
    }
    if (pathname.startsWith('/api/')) {
      const rpcMethod = decodeURIComponent(pathname.slice('/api/'.length));
      if (method === 'POST') {
        await readApi.handle(rpcMethod, viewer, req, res);
        return;
      }
      res.setHeader('Allow', 'POST');
      sendJson(res, 405, { ok: false, errorCode: 'READ_ONLY', errorMessage: 'Use POST.' });
      return;
    }
    sendJson(res, 404, { ok: false, errorCode: 'NOT_FOUND', errorMessage: 'Route not found.' });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((error) => {
      onError(error);
      if (!res.headersSent) {
        sendJson(res, 500, {
          ok: false,
          errorCode: 'INTERNAL_ERROR',
          errorMessage: 'Server error.',
        });
      }
    });
  });

  const host = options.host ?? '0.0.0.0';
  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(options.port ?? 8080, host, () => {
        server.removeListener('error', reject);
        resolve();
      });
    });
  } catch (error) {
    sseHub.closeAll();
    await source.dispose();
    throw error;
  }
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Failed to bind the board server.');
  }

  const refreshSeconds = options.refreshSeconds ?? DEFAULT_REFRESH_SECONDS;
  const timer =
    refreshSeconds > 0
      ? setInterval(() => void refresh().catch(onError), refreshSeconds * 1000)
      : null;
  timer?.unref();

  let closed = false;
  const shownHost = host === '0.0.0.0' || host === '::' ? 'localhost' : host;
  return {
    host,
    port: address.port,
    url: `http://${shownHost}:${address.port}/`,
    backlogDir: source.dir,
    refresh,
    close: async () => {
      if (closed) {
        return;
      }
      closed = true;
      if (timer) {
        clearInterval(timer);
      }
      sseHub.closeAll();
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await source.dispose();
    },
  };
}
