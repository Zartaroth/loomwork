import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUNDLE_REL_PATH, buildCliBundle, CLI_ROOT } from './bundle.mjs';

const tempDir = mkdtempSync(path.join(os.tmpdir(), 'loomwork-cli-bundle-check-'));

try {
  await buildCliBundle(tempDir);

  const builtPath = path.join(CLI_ROOT, BUNDLE_REL_PATH);
  const freshPath = path.join(tempDir, BUNDLE_REL_PATH);

  if (!existsSync(builtPath)) {
    console.error(
      `Missing bundled CLI artifact ${BUNDLE_REL_PATH}.\nRun: pnpm --filter loomwork build`,
    );
    process.exitCode = 1;
  } else {
    const builtBytes = readFileSync(builtPath);
    const freshBytes = readFileSync(freshPath);
    if (!builtBytes.equals(freshBytes)) {
      console.error(
        `Bundled CLI artifact ${BUNDLE_REL_PATH} is out of date with source files.\nRun: pnpm --filter loomwork build`,
      );
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
