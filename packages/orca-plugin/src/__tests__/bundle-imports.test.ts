import { existsSync, readFileSync } from 'node:fs';
import { builtinModules } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const NODE_BUILTINS = new Set([...builtinModules, ...builtinModules.map((mod) => `node:${mod}`)]);

function extractModuleSpecifiers(filePath: string): string[] {
  const sourceText = readFileSync(filePath, 'utf8');
  const sourceFile = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const specifiers: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (
      ts.isExportDeclaration(node) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      specifiers.push(node.moduleSpecifier.text);
    } else if (ts.isCallExpression(node)) {
      const firstArg = node.arguments[0];
      if (firstArg && ts.isStringLiteral(firstArg)) {
        const isDynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
        const isRequireCall =
          ts.isIdentifier(node.expression) && node.expression.text === 'require';
        if (isDynamicImport || isRequireCall) {
          specifiers.push(firstArg.text);
        }
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return specifiers;
}

function assertSpecifiersInsideRoot(bundleRelPath: string, rootDir: string): void {
  const bundlePath = path.join(rootDir, bundleRelPath);
  expect(existsSync(bundlePath)).toBe(true);

  const specifiers = extractModuleSpecifiers(bundlePath);
  for (const spec of specifiers) {
    expect(spec).not.toContain('node_modules');
    expect(spec).not.toContain('@loomwork/');
    if (NODE_BUILTINS.has(spec)) {
      continue;
    }
    expect(spec.startsWith('./') || spec.startsWith('../')).toBe(true);
    const resolved = path.resolve(path.dirname(bundlePath), spec);
    const relFromRoot = path.relative(rootDir, resolved);
    expect(relFromRoot.startsWith('..')).toBe(false);
    expect(path.isAbsolute(relFromRoot)).toBe(false);
    expect(existsSync(resolved)).toBe(true);
  }
}

describe('AC3: packaged plugin bundles have self-contained runtime imports', () => {
  it('AC3: every runtime import in worker/worker.mjs, panel/app.js, editor/app.js resolves inside the output folder without node_modules or workspace paths', () => {
    const manifest = JSON.parse(
      readFileSync(path.join(PLUGIN_ROOT, 'orca-plugin.json'), 'utf8'),
    ) as { main: string };
    expect(manifest.main).toBe('worker/worker.mjs');

    assertSpecifiersInsideRoot('worker/worker.mjs', PLUGIN_ROOT);
    assertSpecifiersInsideRoot('panel/app.js', PLUGIN_ROOT);
    assertSpecifiersInsideRoot('editor/app.js', PLUGIN_ROOT);

    for (const htmlRel of ['panel/index.html', 'editor/index.html']) {
      const htmlPath = path.join(PLUGIN_ROOT, htmlRel);
      const html = readFileSync(htmlPath, 'utf8');
      for (const match of html.matchAll(/(?:src|href)="([^"]+)"/g)) {
        const ref = match[1] ?? '';
        expect(ref).not.toContain('node_modules');
        const resolved = path.resolve(path.dirname(htmlPath), ref);
        const relFromRoot = path.relative(PLUGIN_ROOT, resolved);
        expect(relFromRoot.startsWith('..')).toBe(false);
        expect(existsSync(resolved)).toBe(true);
      }
    }
  });
});
