import type { BoardHost } from '@loomwork/board-ui';

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Creates a `BoardHost` communicating with the localhost web server over HTTP POST and SSE.
 */
export function createWebBoardHost(token: string): BoardHost {
  let eventSource: EventSource | null = null;
  let subscriberCount = 0;

  function acquireEventSource(): EventSource {
    if (!eventSource) {
      const url = `/api/events?token=${encodeURIComponent(token)}`;
      eventSource = new EventSource(url);
    }
    return eventSource;
  }

  function releaseEventSourceIfUnused(): void {
    if (subscriberCount <= 0 && eventSource) {
      eventSource.close();
      eventSource = null;
    }
  }

  return {
    mode: 'sidebar',
    transport: {
      request: async <T = unknown>(method: string, payload?: unknown): Promise<T> => {
        const res = await fetch(`/api/${encodeURIComponent(method)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload ?? {}),
        });
        const text = await res.text();
        let parsed: unknown = null;
        if (text.length > 0) {
          try {
            parsed = JSON.parse(text);
          } catch {
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}: ${text}`);
            }
            throw new Error(`Invalid JSON response from ${method}`);
          }
        }
        if (!res.ok) {
          const errObj = parsed as { errorMessage?: string } | null;
          throw new Error(errObj?.errorMessage ?? `Request ${method} failed (${res.status})`);
        }
        return parsed as T;
      },
      subscribe: <T = unknown>(event: string, handler: (payload: T) => void) => {
        if (event === 'theme' && typeof window !== 'undefined' && window.matchMedia) {
          const media = window.matchMedia('(prefers-color-scheme: dark)');
          const onThemeChange = () => handler((media.matches ? 'dark' : 'light') as T);
          media.addEventListener('change', onThemeChange);
          return () => media.removeEventListener('change', onThemeChange);
        }

        subscriberCount += 1;
        const source = acquireEventSource();
        const listener = (message: Event) => {
          const data = (message as MessageEvent<string>).data;
          if (typeof data !== 'string') {
            return;
          }
          try {
            handler(JSON.parse(data) as T);
          } catch {
            // Ignore malformed SSE payload
          }
        };
        source.addEventListener(event, listener);

        return () => {
          source.removeEventListener(event, listener);
          subscriberCount = Math.max(0, subscriberCount - 1);
          releaseEventSourceIfUnused();
        };
      },
    },
    actions: {
      openExternal: (url: string) => {
        if (isSafeExternalUrl(url)) {
          window.open(url, '_blank', 'noopener,noreferrer');
        }
      },
    },
  };
}
