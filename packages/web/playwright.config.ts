import { existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, defineConfig } from '@playwright/test';

function resolveChromiumExecutable(): string | undefined {
  const override = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (override && existsSync(override)) {
    return override;
  }
  if (existsSync(chromium.executablePath())) {
    return undefined;
  }
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!existsSync(cacheDir)) {
    return undefined;
  }
  for (const entry of readdirSync(cacheDir).sort().reverse()) {
    if (entry.startsWith('chromium_headless_shell-')) {
      const candidate = path.join(
        cacheDir,
        entry,
        'chrome-headless-shell-linux64',
        'chrome-headless-shell',
      );
      if (existsSync(candidate)) {
        return candidate;
      }
    }
    if (entry.startsWith('chromium-')) {
      const candidate = path.join(cacheDir, entry, 'chrome-linux64', 'chrome');
      if (existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return undefined;
}

const executablePath = resolveChromiumExecutable();

export default defineConfig({
  testDir: './layout-tests',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  workers: 1,
  fullyParallel: false,
  reporter: 'list',
  use: {
    headless: true,
    launchOptions: executablePath ? { executablePath } : {},
  },
});
