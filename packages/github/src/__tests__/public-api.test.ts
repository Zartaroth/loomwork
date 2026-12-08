import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import * as github from '../index.ts';

interface PublicApiSnapshot {
  runtime: string[];
  typescript: string[];
}

const TEST_DIR = path.dirname(fileURLToPath(import.meta.url));
const PACKAGE_ROOT = path.resolve(TEST_DIR, '../..');
const SNAPSHOT_PATH = path.join(TEST_DIR, 'public-api-exports.json');

function loadBaselineSnapshot(): PublicApiSnapshot {
  return JSON.parse(readFileSync(SNAPSHOT_PATH, 'utf8')) as PublicApiSnapshot;
}

function collectTypeScriptExportNames(): string[] {
  const entry = path.join(PACKAGE_ROOT, 'src/index.ts');
  const configPath = ts.findConfigFile(PACKAGE_ROOT, ts.sys.fileExists, 'tsconfig.json');
  if (!configPath) {
    throw new Error('Could not find packages/github/tsconfig.json');
  }
  const configFile = ts.readConfigFile(configPath, ts.sys.readFile);
  const parsed = ts.parseJsonConfigFileContent(configFile.config, ts.sys, PACKAGE_ROOT);
  const program = ts.createProgram(parsed.fileNames, parsed.options);
  const checker = program.getTypeChecker();
  const sourceFile = program.getSourceFile(entry);
  if (!sourceFile) {
    throw new Error(`Could not load source file: ${entry}`);
  }
  const symbol = checker.getSymbolAtLocation(sourceFile);
  if (!symbol) {
    throw new Error('Could not resolve module symbol for src/index.ts');
  }
  return checker
    .getExportsOfModule(symbol)
    .map((exp) => exp.getName())
    .sort();
}

describe('@loomwork/github public API (AC2)', () => {
  const baseline = loadBaselineSnapshot();

  it('preserves the exact sorted list of runtime exports', () => {
    const actual = Object.keys(github).sort();
    expect(actual).toEqual(baseline.runtime);
  });

  it('preserves the exact sorted list of TypeScript exports (values and types)', () => {
    const actual = collectTypeScriptExportNames();
    expect(actual).toEqual(baseline.typescript);
  });
});
