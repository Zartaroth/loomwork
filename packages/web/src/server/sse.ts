import type { IncomingMessage, ServerResponse } from 'node:http';

const KEEPALIVE_INTERVAL_MS = 25_000;

/**
 * Manages connected Server-Sent Events streams and broadcasts named events.
 */
export class SseHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly keepaliveTimer: ReturnType<typeof setInterval>;

  constructor() {
    this.keepaliveTimer = setInterval(() => {
      for (const client of this.clients) {
        if (!client.writableEnded) {
          client.write(': keepalive\n\n');
        }
      }
    }, KEEPALIVE_INTERVAL_MS);
    this.keepaliveTimer.unref();
  }

  addClient(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Content-Type-Options': 'nosniff',
    });
    res.write(': connected\n\n');
    this.clients.add(res);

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
    for (const client of this.clients) {
      if (!client.writableEnded) {
        client.write(frame);
      }
    }
  }

  closeAll(): void {
    clearInterval(this.keepaliveTimer);
    for (const client of this.clients) {
      if (!client.writableEnded) {
        client.end();
      }
    }
    this.clients.clear();
  }
}
