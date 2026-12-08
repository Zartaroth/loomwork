import { describe, expect, it } from 'vitest';
import { evaluateTestFileContract } from '../test-contract.ts';

describe('test contract lock heuristics (AC2)', () => {
  it('AC2: deleted-or-renamed flags a deleted contract test file', () => {
    const findings = evaluateTestFileContract({
      file: 'src/__tests__/sample.test.ts',
      redContent: `it('works', () => {\n  expect(1).toBe(1);\n});\n`,
      headContent: null,
    });

    expect(findings.some((f) => f.rule === 'deleted-or-renamed')).toBe(true);
  });

  it('AC2: deleted-or-renamed flags a renamed contract test file', () => {
    const findings = evaluateTestFileContract({
      file: 'src/__tests__/sample.test.ts',
      redContent: `it('works', () => {\n  expect(1).toBe(1);\n});\n`,
      headContent: null,
      renamedTo: 'src/__tests__/renamed.test.ts',
    });

    expect(findings.some((f) => f.rule === 'deleted-or-renamed')).toBe(true);
    expect(findings[0]?.message).toContain('renamed.test.ts');
  });

  it('AC2: skipped-or-focused flags added .skip, .only, .todo, xit, xdescribe, and it.skip-style calls', () => {
    const base = `describe('suite', () => {\n  it('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`;

    const variants = [
      `describe('suite', () => {\n  it.skip('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      `describe('suite', () => {\n  it.only('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      `describe('suite', () => {\n  test.todo('case 1');\n  it('case 2', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      `describe('suite', () => {\n  xit('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      `xdescribe('suite', () => {\n  it('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
      `describe('suite', () => {\n  it.concurrent.skip('case 1', () => {\n    expect(1).toBe(1);\n  });\n});\n`,
    ];

    for (const headContent of variants) {
      const findings = evaluateTestFileContract({
        file: 'src/__tests__/sample.test.ts',
        redContent: base,
        headContent,
      });
      expect(findings.some((f) => f.rule === 'skipped-or-focused')).toBe(true);
    }
  });

  it('AC2: fewer-expects flags fewer expect( calls in the file', () => {
    const redContent = [
      "it('checks two things', () => {",
      '  expect(a).toBe(1);',
      '  expect(b).toBe(2);',
      '});',
      '',
    ].join('\n');
    const headContent = ["it('checks two things', () => {", '  expect(a).toBe(1);', '});', ''].join(
      '\n',
    );

    const findings = evaluateTestFileContract({
      file: 'src/__tests__/sample.test.ts',
      redContent,
      headContent,
    });

    expect(findings.some((f) => f.rule === 'fewer-expects')).toBe(true);
  });

  it('AC2: weakened-matcher flags toEqual or toStrictEqual changed to toMatchObject, toBeTruthy, or toBeDefined', () => {
    const redStrict = `it('eq', () => {\n  expect(res).toStrictEqual({ id: 1, name: 'a' });\n});\n`;
    const redEq = `it('eq', () => {\n  expect(res).toEqual({ id: 1, name: 'a' });\n});\n`;

    for (const [redContent, weakCall] of [
      [redStrict, 'toMatchObject({ id: 1 })'],
      [redStrict, 'toBeTruthy()'],
      [redEq, 'toBeDefined()'],
    ] as const) {
      const headContent = `it('eq', () => {\n  expect(res).${weakCall};\n});\n`;
      const findings = evaluateTestFileContract({
        file: 'src/__tests__/sample.test.ts',
        redContent,
        headContent,
      });
      expect(findings.some((f) => f.rule === 'weakened-matcher')).toBe(true);
    }
  });

  it('AC2: weakened-matcher flags toBe(literal) changed to toBeTruthy or toBeDefined', () => {
    const redContent = `it('lit', () => {\n  expect(res.ok).toBe(true);\n  expect(res.code).toBe(200);\n});\n`;
    const headTruthy = `it('lit', () => {\n  expect(res.ok).toBeTruthy();\n  expect(res.code).toBe(200);\n});\n`;
    const headDefined = `it('lit', () => {\n  expect(res.ok).toBe(true);\n  expect(res.code).toBeDefined();\n});\n`;

    for (const headContent of [headTruthy, headDefined]) {
      const findings = evaluateTestFileContract({
        file: 'src/__tests__/sample.test.ts',
        redContent,
        headContent,
      });
      expect(findings.some((f) => f.rule === 'weakened-matcher')).toBe(true);
    }
  });

  it('AC2: weakened-matcher flags toThrow(arg) changed to toThrow()', () => {
    const redContent = `it('throws', () => {\n  expect(() => fn()).toThrow('INVALID');\n});\n`;
    const headContent = `it('throws', () => {\n  expect(() => fn()).toThrow();\n});\n`;

    const findings = evaluateTestFileContract({
      file: 'src/__tests__/sample.test.ts',
      redContent,
      headContent,
    });

    expect(findings.some((f) => f.rule === 'weakened-matcher')).toBe(true);
  });

  it('AC2: weakened-matcher flags a literal replaced by expect.any( or expect.anything(', () => {
    const redContent = [
      "it('shape', () => {",
      "  expect(res).toEqual({ id: 42, label: 'hello' });",
      "  expect(spy).toHaveBeenCalledWith('secret');",
      '});',
      '',
    ].join('\n');

    const headAny = [
      "it('shape', () => {",
      "  expect(res).toEqual({ id: expect.any(Number), label: 'hello' });",
      "  expect(spy).toHaveBeenCalledWith('secret');",
      '});',
      '',
    ].join('\n');

    const headAnything = [
      "it('shape', () => {",
      "  expect(res).toEqual({ id: 42, label: 'hello' });",
      '  expect(spy).toHaveBeenCalledWith(expect.anything());',
      '});',
      '',
    ].join('\n');

    for (const headContent of [headAny, headAnything]) {
      const findings = evaluateTestFileContract({
        file: 'src/__tests__/sample.test.ts',
        redContent,
        headContent,
      });
      expect(findings.some((f) => f.rule === 'weakened-matcher')).toBe(true);
    }
  });

  it('AC2: legitimate changes (new test added, stricter matcher, renamed variable) are not flagged', () => {
    const redContent = [
      "it('checks output', () => {",
      '  const out = compute();',
      '  expect(out).toBeTruthy();',
      '  expect(out).toMatchObject({ id: 1 });',
      '});',
      '',
    ].join('\n');

    const headContent = [
      "it('checks output', () => {",
      '  const computedOutput = compute();',
      '  expect(computedOutput).toBe(true);',
      "  expect(computedOutput).toStrictEqual({ id: 1, status: 'ok' });",
      '});',
      '',
      "it('adds a brand new test with expect.any', () => {",
      '  expect(makeId()).toEqual(expect.any(String));',
      '});',
      '',
    ].join('\n');

    const findings = evaluateTestFileContract({
      file: 'src/__tests__/sample.test.ts',
      redContent,
      headContent,
    });

    expect(findings).toEqual([]);
  });
});
