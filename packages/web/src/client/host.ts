import {
  normalizeInterfaceLanguage,
  type BoardHost,
  type InterfaceLanguageSetting,
} from '@loomwork/board-ui';

const INTERFACE_LANGUAGE_STORAGE_KEY = 'loomwork.interfaceLanguage';

function readStoredInterfaceLanguage(): InterfaceLanguageSetting {
  try {
    if (typeof localStorage === 'undefined') {
      return 'auto';
    }
    return (
      normalizeInterfaceLanguage(localStorage.getItem(INTERFACE_LANGUAGE_STORAGE_KEY)) ?? 'auto'
    );
  } catch {
    return 'auto';
  }
}

function writeStoredInterfaceLanguage(language: InterfaceLanguageSetting): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(INTERFACE_LANGUAGE_STORAGE_KEY, language);
    }
  } catch {
    // Ignore storage failures (e.g. private browsing restrictions)
  }
}

function isSafeExternalUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl, window.location.href);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export interface WebBoardHostOptions {
  /** Hides every control that writes (the deployed board). */
  readOnly?: boolean;
}

/**
 * Creates a `BoardHost` communicating with the web server over HTTP POST and SSE. With an empty
 * `token` it relies on the session cookie (the deployed board) and goes to `/login` on a 401.
 */
export function createWebBoardHost(token: string, options: WebBoardHostOptions = {}): BoardHost {
  let eventSource: EventSource | null = null;
  let subscriberCount = 0;

  function acquireEventSource(): EventSource {
    if (!eventSource) {
      const url = token ? `/api/events?token=${encodeURIComponent(token)}` : '/api/events';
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
    readOnly: options.readOnly === true,
    language: readStoredInterfaceLanguage(),
    locale: typeof navigator !== 'undefined' ? navigator.language : undefined,
    transport: {
      request: async <T = unknown>(method: string, payload?: unknown): Promise<T> => {
        const res = await fetch(`/api/${encodeURIComponent(method)}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload ?? {}),
        });
        if (res.status === 401 && !token) {
          window.location.assign('/login');
        }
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
      setLanguage: (language) => {
        writeStoredInterfaceLanguage(language);
      },
    },
  };
}
