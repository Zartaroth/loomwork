import { afterEach, describe, expect, it } from 'vitest';
import { createWebBoardHost } from '../host.ts';

const originalLocalStorage = globalThis.localStorage;
const originalNavigator = globalThis.navigator;

function installBrowserGlobals(opts: { stored?: string | null; navigatorLanguage?: string }) {
  const store = new Map<string, string>();
  if (opts.stored !== undefined && opts.stored !== null) {
    store.set('loomwork.interfaceLanguage', opts.stored);
  }
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, val: string) => {
        store.set(key, val);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    },
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { language: opts.navigatorLanguage ?? 'en-US' },
  });
  return store;
}

afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: originalLocalStorage,
  });
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: originalNavigator,
  });
});

describe('LW-0059 Web host interface language', () => {
  it('AC2/AC3: defaults to auto with browser locale, provides setLanguage, and remembers choice in localStorage', () => {
    const store = installBrowserGlobals({ navigatorLanguage: 'es-MX' });

    const initialHost = createWebBoardHost('tok') as ReturnType<typeof createWebBoardHost> & {
      language?: string;
      actions: { setLanguage?: (lang: 'en' | 'es') => void };
    };

    expect(initialHost.language).toBe('auto');
    expect(initialHost.locale).toBe('es-MX');
    expect(typeof initialHost.actions.setLanguage).toBe('function');

    initialHost.actions.setLanguage!('en');
    expect(store.get('loomwork.interfaceLanguage')).toBe('en');

    const reloadedHost = createWebBoardHost('tok') as ReturnType<typeof createWebBoardHost> & {
      language?: string;
    };
    expect(reloadedHost.language).toBe('en');
  });
});
