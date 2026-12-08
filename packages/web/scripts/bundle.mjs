import { mkdirSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';
import prettier from 'prettier';
import prettierConfig from '@loomwork/config/prettier';

export const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GENERATED_PAGE_REL_PATH = 'src/page/page-html.generated.ts';

function escapeInlineTagContent(content, tagName) {
  const pattern = new RegExp(`</${tagName}`, 'gi');
  return content.replace(pattern, `<\\/${tagName}`);
}

export function renderPageHtml(css, js) {
  const safeCss = escapeInlineTagContent(css, 'style');
  const safeJs = escapeInlineTagContent(js, 'script');
  return [
    '<!doctype html>',
    '<html lang="en">',
    '  <head>',
    '    <meta charset="utf-8" />',
    '    <meta name="viewport" content="width=device-width, initial-scale=1" />',
    '    <title>Loomwork Board</title>',
    `    <style>${safeCss}</style>`,
    '  </head>',
    '  <body>',
    '    <div id="app" class="app-shell"></div>',
    `    <script>${safeJs}</script>`,
    '  </body>',
    '</html>',
    '',
  ].join('\n');
}

export async function buildWebPageBundle(outRoot = WEB_ROOT) {
  const [jsResult, cssResult] = await Promise.all([
    esbuild.build({
      entryPoints: [path.join(WEB_ROOT, 'src/client/main.ts')],
      absWorkingDir: WEB_ROOT,
      bundle: true,
      minify: true,
      sourcemap: false,
      write: false,
      platform: 'browser',
      format: 'iife',
      target: 'es2022',
    }),
    esbuild.build({
      entryPoints: [path.join(WEB_ROOT, 'src/client/styles.css')],
      absWorkingDir: WEB_ROOT,
      bundle: true,
      minify: true,
      sourcemap: false,
      write: false,
    }),
  ]);

  const jsCode = jsResult.outputFiles?.[0]?.text ?? '';
  const cssCode = cssResult.outputFiles?.[0]?.text ?? '';
  const html = renderPageHtml(cssCode, jsCode);

  const outFile = path.join(outRoot, GENERATED_PAGE_REL_PATH);
  const outDir = path.dirname(outFile);
  mkdirSync(outDir, { recursive: true });
  const tmpFile = path.join(outDir, `.page-html.${process.pid}.tmp.ts`);

  const rawModuleSource = [
    '// Generated file — do not edit by hand. Built by packages/web/scripts/bundle.mjs.',
    `export const WEB_BOARD_HTML = ${JSON.stringify(html)};`,
    '',
  ].join('\n');

  const moduleSource = await prettier.format(rawModuleSource, {
    ...prettierConfig,
    parser: 'typescript',
  });

  writeFileSync(tmpFile, moduleSource, 'utf8');
  renameSync(tmpFile, outFile);
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  await buildWebPageBundle();
}
