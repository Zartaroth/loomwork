import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildWebPageBundle, GENERATED_PAGE_REL_PATH, WEB_ROOT } from './bundle.mjs';

const tempDir = mkdtempSync(path.join(os.tmpdir(), 'loomwork-web-bundle-check-'));

try {
  await buildWebPageBundle(tempDir);

  const builtPath = path.join(WEB_ROOT, GENERATED_PAGE_REL_PATH);
  const freshPath = path.join(tempDir, GENERATED_PAGE_REL_PATH);

  if (!existsSync(builtPath)) {
    console.error(
      `Missing generated web page artifact ${GENERATED_PAGE_REL_PATH}.\nRun: pnpm --filter @loomwork/web build`,
    );
    process.exitCode = 1;
  } else {
    const builtBytes = readFileSync(builtPath);
    const freshBytes = readFileSync(freshPath);
    if (!builtBytes.equals(freshBytes)) {
      console.error(
        `Generated web page artifact ${GENERATED_PAGE_REL_PATH} is out of date with source files.\nRun: pnpm --filter @loomwork/web build`,
      );
      process.exitCode = 1;
    }
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
