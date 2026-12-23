import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

/** Marker a line carries when it must read the real environment (with the reason after it). */
export const ALLOW_MARKER = 'isolated-env: allow';

const SPAWNS = /\b(execFile|execFileSync|spawn|spawnSync|exec|execSync|fork|execa)\b|\brunCli\(/;
const RAW_ENV: Array<{ name: string; pattern: RegExp }> = [
  { name: 'spreads process.env', pattern: /\.\.\.\s*process\.env\b/ },
  { name: 'passes process.env as env', pattern: /\benv\s*:\s*process\.env\b(?!\s*[.[])/ },
  { name: 'copies process.env', pattern: /(Object\.assign|structuredClone)\([^)]*process\.env\b/ },
];

export interface RawEnvViolation {
  file: string;
  line: number;
  problem: string;
  text: string;
}

/** Lines of a test file that hand `process.env` (or a copy of it) to a process. */
export function findRawEnvUses(file: string, source: string): RawEnvViolation[] {
  if (!SPAWNS.test(source)) return [];
  const found: RawEnvViolation[] = [];
  source.split('\n').forEach((text, index) => {
    if (text.includes(ALLOW_MARKER)) return;
    for (const rule of RAW_ENV) {
      if (rule.pattern.test(text)) {
        found.push({ file, line: index + 1, problem: rule.name, text: text.trim() });
      }
    }
  });
  return found;
}

function isScanned(file: string): boolean {
  return /\.ts$/.test(file) && /[\\/](__tests__|test-support)[\\/]/.test(file);
}

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else if (isScanned(full)) out.push(full);
  }
}

/** Scans every test file in the `src` folder of each package (except `skip`, the guard itself). */
export function scanTestFiles(root: string, skip: readonly string[] = []): RawEnvViolation[] {
  const packagesDir = path.join(root, 'packages');
  const files: string[] = [];
  for (const pkg of readdirSync(packagesDir)) {
    const src = path.join(packagesDir, pkg, 'src');
    try {
      if (statSync(src).isDirectory()) walk(src, files);
    } catch {
      // A package without src has nothing to scan.
    }
  }
  return files
    .filter((file) => !skip.some((name) => file.endsWith(name)))
    .flatMap((file) => findRawEnvUses(path.relative(root, file), readFileSync(file, 'utf8')));
}
