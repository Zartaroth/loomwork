import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import type { TicketPhase } from '@loomwork/core';
import { WEB_BOARD_HTML } from '../page/index.ts';
import { baseHeaders, buildCsp } from './headers.ts';
import { createWebApiContext, sendJson } from './api.ts';
import {
  extractHeaderToken,
  extractQueryToken,
  generateAuthToken,
  isAllowedHostHeader,
  isValidToken,
} from './security.ts';
import { SseHub } from './sse.ts';
import { BacklogDirectoryWatcher } from './watcher.ts';

const WATCH_SUPPRESSION_MS = 500;
const SECURITY_HEADERS = baseHeaders(buildCsp(WEB_BOARD_HTML));

export interface WebBoardServerOptions {
  cwd: string;
  port?: number;
  initialPhase?: TicketPhase;
  debounceMs?: number;
}

export interface BoundAddressInfo {
  address: string;
  family: string;
  port: number;
}

export interface WebBoardServer {
  readonly host: '127.0.0.1';
  readonly port: number;
  readonly address: BoundAddressInfo;
  readonly token: string;
  readonly url: string;
  close(): Promise<void>;
}

function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(html);
}

/**
 * Starts the local HTTP + SSE board server bound strictly to `127.0.0.1`.
 */
export async function startWebBoardServer(options: WebBoardServerOptions): Promise<WebBoardServer> {
  const token = generateAuthToken();
  const sseHub = new SseHub();
  let suppressWatchUntil = 0;
  let boundPort = options.port ?? 0;

  let apiRef: ReturnType<typeof createWebApiContext> | null = null;
  const watcher = new BacklogDirectoryWatcher(() => {
    if (Date.now() < suppressWatchUntil || !apiRef) {
      return;
    }
    void apiRef
      .buildSnapshot()
      .then((snapshot) => {
        sseHub.broadcast('backlog.updated', snapshot);
      })
      .catch(() => undefined);
  }, options.debounceMs);

  const api = createWebApiContext({
    cwd: options.cwd,
    initialPhase: options.initialPhase,
    beforeMutation: () => {
      suppressWatchUntil = Date.now() + WATCH_SUPPRESSION_MS;
    },
    onMutated: (snapshot) => {
      suppressWatchUntil = Date.now() + WATCH_SUPPRESSION_MS;
      sseHub.broadcast('backlog.updated', snapshot);
    },
    onLocationResolved: (loc) => {
      watcher.updateTarget(loc.backlogDir);
    },
  });
  apiRef = api;

  const handleRequest = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Set before any answer so JSON, errors and the event stream carry them too.
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }
    if (!isAllowedHostHeader(req.headers.host, boundPort)) {
      sendJson(res, 403, {
        ok: false,
        errorCode: 'FORBIDDEN_HOST',
        errorMessage: 'Forbidden Host header.',
      });
      return;
    }

    const url = new URL(req.url ?? '/', `http://127.0.0.1:${boundPort}`);
    const method = req.method ?? 'GET';

    if (method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      if (!isValidToken(extractQueryToken(url), token)) {
        sendJson(res, 401, {
          ok: false,
          errorCode: 'UNAUTHORIZED',
          errorMessage: 'Missing or invalid token.',
        });
        return;
      }
      sendHtml(res, WEB_BOARD_HTML);
      return;
    }

    if (method === 'GET' && url.pathname === '/api/events') {
      const candidate = extractQueryToken(url) ?? extractHeaderToken(req.headers);
      if (!isValidToken(candidate, token)) {
        sendJson(res, 401, {
          ok: false,
          errorCode: 'UNAUTHORIZED',
          errorMessage: 'Missing or invalid token.',
        });
        return;
      }
      sseHub.addClient(req, res);
      return;
    }

    if (!isValidToken(extractHeaderToken(req.headers), token)) {
      sendJson(res, 401, {
        ok: false,
        errorCode: 'UNAUTHORIZED',
        errorMessage: 'Missing or invalid token.',
      });
      return;
    }

    if (method === 'POST' && url.pathname.startsWith('/api/')) {
      const rpcMethod = decodeURIComponent(url.pathname.slice('/api/'.length));
      await api.handleApiPost(rpcMethod, req, res);
      return;
    }

    sendJson(res, 404, {
      ok: false,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Route not found.',
    });
  };

  const server = http.createServer((req, res) => {
    void handleRequest(req, res).catch((error) => {
      if (!res.headersSent) {
        const message = error instanceof Error ? error.message : String(error);
        sendJson(res, 500, { ok: false, errorCode: 'INTERNAL_ERROR', errorMessage: message });
      }
    });
  });

  await new Promise<void>((resolve, reject) => {
    const onError = (err: Error) => reject(err);
    server.once('error', onError);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.removeListener('error', onError);
      resolve();
    });
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Failed to bind web board server to 127.0.0.1.');
  }
  boundPort = addr.port;

  // Prime location resolution so the .loomwork/ watcher starts immediately even before the first page load.
  await api.buildSnapshot().catch(() => undefined);

  let closed = false;
  return {
    host: '127.0.0.1',
    port: boundPort,
    address: {
      address: addr.address,
      family: addr.family,
      port: addr.port,
    },
    token,
    url: `http://127.0.0.1:${boundPort}/?token=${token}`,
    close: async () => {
      if (closed) {
        return;
      }
      closed = true;
      watcher.dispose();
      sseHub.closeAll();
      server.closeAllConnections?.();
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    },
  };
}
