import type { IncomingMessage, ServerResponse } from 'node:http';

const KEEPALIVE_INTERVAL_MS = 25_000;

/**
 * Manages connected Server-Sent Events streams and broadcasts named events.
 */
export class SseHub {
  private readonly clients = new Map<ServerResponse, unknown>();
  private readonly keepaliveTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.keepaliveTimer = setInterval(() => {
      for (const client of this.clients.keys()) {
        if (!client.writableEnded) {
          client.write(': keepalive\n\n');
        }
      }
    }, KEEPALIVE_INTERVAL_MS);
    this.keepaliveTimer.unref();
  }

  /** `meta` travels with the client so `broadcastEach` can tailor the payload (the serve mode). */
  addClient(req: IncomingMessage, res: ServerResponse, meta?: unknown): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff',
    });
    res.write(': connected\n\n');
    this.clients.set(res, meta);

    const cleanup = () => {
      this.clients.delete(res);
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  broadcast(event: string, payload: unknown): void {
    if (this.clients.size === 0) {
      return;
    }
    const frame = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of this.clients.keys()) {
      if (!client.writableEnded) {
        client.write(frame);
      }
    }
  }

  /** Like `broadcast`, with one payload per client built from the `meta` it connected with. */
  broadcastEach(event: string, build: (meta: unknown) => unknown): void {
    for (const [client, meta] of this.clients) {
      if (!client.writableEnded) {
        client.write(`event: ${event}\ndata: ${JSON.stringify(build(meta))}\n\n`);
      }
    }
  }

  closeAll(): void {
    clearInterval(this.keepaliveTimer);
    for (const client of this.clients.keys()) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    this.clients.clear();
  }
}
