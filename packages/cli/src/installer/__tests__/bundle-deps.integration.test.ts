import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CLI_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

describe('AC6: the bundled CLI has no runtime dependencies', () => {
  it('AC6: package.json has no dependencies, @clack/prompts is a devDependency, and the bundle inlines it', () => {
    const pkg = JSON.parse(readFileSync(path.join(CLI_ROOT, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      engines?: { node?: string };
      scripts: Record<string, string>;
    };
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(pkg.devDependencies?.['@clack/prompts']).toBeDefined();
    expect(pkg.engines?.node).toBe('>=22');
    expect(pkg.scripts['bundle:check']).toBeDefined();
    const bundle = readFileSync(path.join(CLI_ROOT, 'dist/loomwork.mjs'), 'utf8');
    expect(bundle).not.toMatch(/(from|import\()\s*["']@clack\/prompts["']/);
  });
});
