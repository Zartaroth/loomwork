import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import esbuild from 'esbuild';
import { BacklogService, type ActorContext } from '@loomwork/core';
import { createIsolatedEnv } from '@loomwork/config/test-env';
import { startWebBoardServer, type WebBoardServer } from '../src/server/index.ts';

const execFileAsync = promisify(execFile);

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(WEB_ROOT, '../..');

const OWNER_ACTOR: ActorContext = {
  role: 'owner',
  tier: null,
  actor: 'owner',
  ownedTicketId: null,
  rule: 'override',
  worktree: null,
  sessionId: null,
  dispatchId: null,
  terminalHandle: null,
  orcaAgent: null,
  reason: 'Playwright layout test fixture owner',
};

export interface LayoutFixture {
  repoDir: string;
  webServer: WebBoardServer;
  webUrl: string;
  sidebarUrl: (opts?: {
    theme?: 'light' | 'dark';
    openBoardError?: string;
    hostTheme?: 'web' | 'plugin';
    lang?: 'en' | 'es';
  }) => string;
  cleanup: () => Promise<void>;
}

let cachedBundles: { js: string; webCss: string; pluginCss: string } | null = null;

async function buildSidebarBundles(): Promise<{ js: string; webCss: string; pluginCss: string }> {
  if (cachedBundles) {
    return cachedBundles;
  }

  const entrySource = `
    import { mountBoard } from '@loomwork/board-ui';
    import { createWebBoardHost } from './src/client/host.ts';
    const root = document.getElementById('app');
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token') ?? '';
    const openBoardError = params.get('openBoardError');
    const langParam = params.get('lang');
    const baseHost = createWebBoardHost(token);
    const { setLanguage: _webSetLanguage, ...sidebarActions } = baseHost.actions;
    mountBoard(root, {
      ...baseHost,
      ...(langParam === 'en' || langParam === 'es' ? { language: langParam } : {}),
      actions: {
        ...sidebarActions,
        openBoard: async () => {
          if (openBoardError) {
            return { ok: false, error: openBoardError };
          }
          return { ok: true, path: '.loomwork/board.loomwork' };
        },
      },
    });
  `;

  const [jsResult, webCssResult, pluginCssResult] = await Promise.all([
    esbuild.build({
      stdin: {
        contents: entrySource,
        resolveDir: WEB_ROOT,
        loader: 'ts',
      },
      bundle: true,
      minify: false,
      write: false,
      platform: 'browser',
      format: 'iife',
      target: 'es2022',
    }),
    esbuild.build({
      entryPoints: [path.join(WEB_ROOT, 'src/client/styles.css')],
      absWorkingDir: WEB_ROOT,
      bundle: true,
      minify: false,
      write: false,
    }),
    esbuild.build({
      entryPoints: [path.join(REPO_ROOT, 'packages/orca-plugin/src/host/theme.css')],
      absWorkingDir: path.join(REPO_ROOT, 'packages/orca-plugin'),
      bundle: true,
      minify: false,
      write: false,
    }),
  ]);

  cachedBundles = {
    js: jsResult.outputFiles?.[0]?.text ?? '',
    webCss: webCssResult.outputFiles?.[0]?.text ?? '',
    pluginCss: pluginCssResult.outputFiles?.[0]?.text ?? '',
  };
  return cachedBundles;
}

function renderSidebarPage(css: string, js: string, theme: 'light' | 'dark'): string {
  const pluginFallbackVars = `:root {
    --orca-background: ${theme === 'dark' ? '#0f172a' : '#ffffff'};
    --orca-foreground: ${theme === 'dark' ? '#f8fafc' : '#0f172a'};
    --orca-muted: ${theme === 'dark' ? '#1e293b' : '#f1f5f9'};
    --orca-muted-foreground: ${theme === 'dark' ? '#94a3b8' : '#64748b'};
    --orca-card: ${theme === 'dark' ? '#111827' : '#ffffff'};
    --orca-popover: ${theme === 'dark' ? '#1e293b' : '#ffffff'};
    --orca-popover-foreground: ${theme === 'dark' ? '#f8fafc' : '#0f172a'};
    --orca-border: ${theme === 'dark' ? '#334155' : '#e2e8f0'};
    --orca-input: ${theme === 'dark' ? '#475569' : '#cbd5e1'};
    --orca-primary: ${theme === 'dark' ? '#3b82f6' : '#2563eb'};
    --orca-primary-foreground: #ffffff;
    --orca-secondary: ${theme === 'dark' ? '#1e293b' : '#f1f5f9'};
    --orca-secondary-foreground: ${theme === 'dark' ? '#f8fafc' : '#0f172a'};
    --orca-accent: ${theme === 'dark' ? '#334155' : '#e2e8f0'};
    --orca-accent-foreground: ${theme === 'dark' ? '#f8fafc' : '#0f172a'};
    --orca-destructive: ${theme === 'dark' ? '#ef4444' : '#dc2626'};
  }`;

  return [
    '<!doctype html>',
    `<html lang="en" class="${theme}" data-theme="${theme}">`,
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '    <title>Loomwork Sidebar Harness</title>',
    `    <style>${pluginFallbackVars}\n${css}</style>`,
    '  </head>',
    '  <body>',
    '    <div id="app" class="app-shell"></div>',
    `    <script>${js}</script>`,
    '  </body>',
    '</html>',
  ].join('\n');
}

function proxyRequest(
  targetPort: number,
  token: string,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  const proxyReq = http.request(
    {
      hostname: '127.0.0.1',
      port: targetPort,
      path: req.url ?? '/',
      method: req.method,
      headers: {
        ...req.headers,
        host: `127.0.0.1:${targetPort}`,
        authorization: `Bearer ${token}`,
      },
    },
    (proxyRes) => {
      res.writeHead(proxyRes.statusCode ?? 500, proxyRes.headers);
      proxyRes.pipe(res);
    },
  );
  proxyReq.on('error', (err) => {
    if (!res.headersSent) {
      res.writeHead(502);
    }
    res.end(err.message);
  });
  req.pipe(proxyReq);
}

export async function createLayoutFixture(language: 'en' | 'es' = 'en'): Promise<LayoutFixture> {
  const repoDir = await fs.mkdtemp(path.join(os.tmpdir(), 'loomwork-layout-fixture-'));
  const isolated = createIsolatedEnv();
  const gitEnv = isolated.env;

  await execFileAsync('git', ['init', '-b', 'develop'], { cwd: repoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'user.name', 'Layout Test'], { cwd: repoDir, env: gitEnv });
  await execFileAsync('git', ['config', 'user.email', 'layout@loomwork.local'], {
    cwd: repoDir,
    env: gitEnv,
  });
  await fs.writeFile(path.join(repoDir, 'README.md'), '# Layout Fixture\n', 'utf8');
  await execFileAsync('git', ['add', 'README.md'], { cwd: repoDir, env: gitEnv });
  await execFileAsync('git', ['commit', '-m', 'chore: init'], { cwd: repoDir, env: gitEnv });

  const service = new BacklogService({
    cwd: repoDir,
    env: gitEnv,
    disablePush: true,
    actorOverride: OWNER_ACTOR,
  });

  await service.init({
    name: 'fivold-platform-workspace',
    prefix: 'FIV',
    language,
    areas: ['board-ui', 'web', 'core', 'docs'],
    phases: [
      { id: 0, name: 'Foundation', description: 'Phase 0' },
      { id: 1, name: 'Core Engine', description: 'Phase 1' },
      { id: 2, name: 'Board & Integration', description: 'Phase 2' },
      { id: 3, name: 'GitHub Sync', description: 'Phase 3' },
      { id: 4, name: 'Packaging & CLI', description: 'Phase 4' },
      { id: 5, name: 'Release & Polish', description: 'Phase 5' },
    ],
  });

  const makeSpec = (summary: string) =>
    [
      '### Objective',
      summary,
      '',
      '### Context',
      'Fixture ticket for layout verification with _italics around `code`_ and `snake_case_name`.',
      '',
      '### Scope',
      '- Check narrow sidebar and wide Kanban layout.',
      '',
      '### Done when',
      '- [ ] AC1 — Regression test and layout assertions pass cleanly',
      ...Array.from({ length: 14 }, (_, idx) => `- [ ] AC${idx + 2} — Long checklist line ${idx + 1} for scroll`),
    ].join('\n');

  const backlogTitles = [
    'Fix narrow header clipping and overflow',
    'Support collapsible empty Kanban columns',
    'Theme scrollbars with design tokens',
    'Verify phase tabs scrolling and fade hint',
    'Inspect detail drawer scroll area and Markdown',
  ];

  for (let i = 0; i < backlogTitles.length; i += 1) {
    await service.create({
      title: backlogTitles[i]!,
      type: 'bug',
      phase: i === 0 ? 2 : i,
      area: ['board-ui', 'web'],
      role: 'builder',
      size: 'M',
      priority: i === 0 ? 'alta' : 'media',
      spec: makeSpec(backlogTitles[i]!),
    });
  }

  for (let i = 0; i < 3; i += 1) {
    const created = await service.create({
      title: `Completed milestone item ${i + 1}`,
      type: 'feature',
      phase: i,
      area: ['core'],
      role: 'solver',
      size: 'S',
      priority: 'baja',
      spec: makeSpec(`Completed item ${i + 1}`),
    });
    const ticketId = created.ticket.frontmatter.id;
    await service.move(ticketId, 'ready');
    await service.move(ticketId, 'planning');
    await service.plan(ticketId, '- [ ] T1 Complete fixture task\n');
    await service.move(ticketId, 'in-progress');
    await service.task(ticketId, 'T1', { done: true });
    await service.report(ticketId, 'Completed in fixture.\n');
    await service.move(ticketId, 'in-review', { pr: 10 + i });
    await service.move(ticketId, 'done');
  }

  const webServer = await startWebBoardServer({ cwd: repoDir });
  const bundles = await buildSidebarBundles();

  const harnessServer = http.createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname.startsWith('/api/')) {
      proxyRequest(webServer.port, webServer.token, req, res);
      return;
    }
    const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
    const css =
      url.searchParams.get('hostTheme') === 'plugin' ? bundles.pluginCss : bundles.webCss;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(renderSidebarPage(css, bundles.js, theme));
  });

  await new Promise<void>((resolve) => {
    harnessServer.listen(0, '127.0.0.1', () => resolve());
  });
  const harnessAddr = harnessServer.address();
  const harnessPort = typeof harnessAddr === 'object' && harnessAddr ? harnessAddr.port : 0;

  return {
    repoDir,
    webServer,
    webUrl: webServer.url,
    sidebarUrl: (opts = {}) => {
      const params = new URLSearchParams({ token: webServer.token });
      if (opts.theme) params.set('theme', opts.theme);
      if (opts.openBoardError) params.set('openBoardError', opts.openBoardError);
      if (opts.hostTheme) params.set('hostTheme', opts.hostTheme);
      if (opts.lang) params.set('lang', opts.lang);
      return `http://127.0.0.1:${harnessPort}/?${params.toString()}`;
    },
    cleanup: async () => {
      harnessServer.closeAllConnections?.();
      await new Promise<void>((resolve) => harnessServer.close(() => resolve()));
      await webServer.close();
      await fs.rm(repoDir, { recursive: true, force: true });
      isolated.cleanup();
    },
  };
}
