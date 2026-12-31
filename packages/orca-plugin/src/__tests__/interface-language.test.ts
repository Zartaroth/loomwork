import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createOrcaBoardHost } from '../host/index.ts';
import type { JsonValue, OrcaFrameApi } from '../types/index.ts';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

describe('LW-0059 Orca plugin language setting', () => {
  it('AC1/AC3: declares language setting (auto, en, es) in orca-plugin.json without adding capabilities', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(PLUGIN_ROOT, 'orca-plugin.json'), 'utf8'),
    ) as {
      contributes: {
        settings: Array<{
          key: string;
          type: string;
          default?: unknown;
          enum?: unknown[];
          enumLabels?: string[];
        }>;
      };
      capabilities: Array<{ kind: string }>;
    };

    const langSetting = manifest.contributes.settings.find((s) => s.key === 'language');
    expect(langSetting).toBeDefined();
    expect(langSetting?.type).toBe('string');
    expect(langSetting?.default).toBe('auto');
    expect(langSetting?.enum).toEqual(['auto', 'en', 'es']);
    expect(langSetting?.enumLabels).toHaveLength(3);

    expect(manifest.capabilities.map((c) => c.kind)).toEqual([
      'workspace:read',
      'workspace:write',
      'agent:read',
      'settings:own',
      'storage:own',
    ]);
  });

  it('AC2/AC3: host reads language setting, exposes orca.locale, and emits language changes on settings.onDidChange', async () => {
    let currentLanguage: JsonValue = 'es';
    let settingsListener: ((change: { key: string }) => void) | null = null;

    const fakeOrca: OrcaFrameApi = {
      api: { major: 1, minor: 0 },
      locale: 'en-US',
      host: { has: () => false, call: async () => undefined },
      on: () => ({ dispose: () => {} }),
      plugin: {
        request: vi.fn(),
        on: () => ({ dispose: () => {} }),
      },
      storage: {
        get: async () => null,
        set: async () => {},
        delete: async () => {},
        keys: async () => [],
        onDidChange: () => ({ dispose: () => {} }),
      },
      settings: {
        get: (async (key?: string) =>
          key === 'language'
            ? currentLanguage
            : { language: currentLanguage }) as OrcaFrameApi['settings']['get'],
        set: async (_k, v) => {
          currentLanguage = v;
        },
        onDidChange: (listener) => {
          settingsListener = listener;
          return { dispose: () => {} };
        },
      },
    };

    const host = createOrcaBoardHost('sidebar', fakeOrca) as ReturnType<
      typeof createOrcaBoardHost
    > & {
      resolveLanguage?: () => Promise<string>;
    };

    expect(host.locale).toBe('en-US');
    expect(typeof host.resolveLanguage).toBe('function');
    expect(await host.resolveLanguage!()).toBe('es');

    const received: string[] = [];
    const unsub = host.transport.subscribe<string>('language', (lang) => {
      received.push(lang);
    });

    currentLanguage = 'en';
    (settingsListener as ((change: { key: string }) => void) | null)?.({ key: 'language' });
    await new Promise((r) => setTimeout(r, 10));

    expect(received).toEqual(['en']);
    unsub();
  });
});
