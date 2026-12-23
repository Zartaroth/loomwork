import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { createConfig } from './index.js';

const cwd = new URL('../', import.meta.url).pathname;

async function failures(
  code: string,
  options: Parameters<typeof createConfig>[0] = {},
  filePath = 'src/example.ts',
): Promise<string[]> {
  const eslint = new ESLint({
    cwd,
    overrideConfigFile: true,
    overrideConfig: createConfig(options) as unknown as ESLint.Options['overrideConfig'],
  });
  const [result] = await eslint.lintText(code, { filePath: `${cwd}${filePath}` });
  return (result?.messages ?? []).map((m) => m.ruleId ?? 'parse-error');
}

describe('@loomwork/config ESLint rules', () => {
  it('enforces max 450 lines per file', async () => {
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => `export const v${i} = ${i};`).join('\n');
    expect(await failures(lines(451), {}, 'src/big.ts')).toContain('max-lines');
    expect(await failures(lines(450), {}, 'src/ok.ts')).not.toContain('max-lines');
  });

  it('exempts generated files from max-lines', async () => {
    const lines = Array.from({ length: 460 }, (_, i) => `export type T${i} = ${i};`).join('\n');
    expect(
      await failures(lines, { generated: ['src/generated.ts'] }, 'src/generated.ts'),
    ).not.toContain('max-lines');
  });

  it('forbids explicit any', async () => {
    expect(await failures('export const a: any = 1;')).toContain(
      '@typescript-eslint/no-explicit-any',
    );
  });

  it('enforces consistent-type-imports', async () => {
    expect(await failures("import { Foo } from './foo.js';\nexport type Bar = Foo;\n")).toContain(
      '@typescript-eslint/consistent-type-imports',
    );
  });

  it('enforces eqeqeq and no-console (except warn/error)', async () => {
    expect(await failures('export const eq = (a: number, b: number) => a == b;')).toContain(
      'eqeqeq',
    );
    expect(await failures("console.log('hi');")).toContain('no-console');
    expect(await failures("console.warn('hi');\nconsole.error('err');\n")).toEqual([]);
  });

  it('allows unused variables prefixed with underscore and rejects others', async () => {
    expect(await failures('export const fn = (_unused: string, used: number) => used;')).toEqual(
      [],
    );
    expect(await failures('export const fn = (unused: string) => 1;')).toContain(
      '@typescript-eslint/no-unused-vars',
    );
  });

  it('does not enforce Fivold frontend-only fetch or localStorage restrictions', async () => {
    expect(await failures("void globalThis.fetch('/x');")).toEqual([]);
    expect(await failures("void localStorage.getItem('token');")).toEqual([]);
  });
});
