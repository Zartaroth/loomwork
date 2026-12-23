import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BUNDLE_REL_PATH,
  buildCliBundle,
  CLI_ROOT,
  PLUGIN_ASSETS_REL_DIR,
  PLUGIN_RUNTIME_FILES,
} from './bundle.mjs';

const tempDir = mkdtempSync(path.join(os.tmpdir(), 'loomwork-cli-bundle-check-'));

try {
  await buildCliBundle(tempDir);

  const stale = [];
  const checkFile = (relPath) => {
    const builtPath = path.join(CLI_ROOT, relPath);
    const freshPath = path.join(tempDir, relPath);
    if (!existsSync(builtPath)) {
      stale.push(`${relPath} (missing)`);
      return;
    }
    if (!readFileSync(builtPath).equals(readFileSync(freshPath))) {
      stale.push(`${relPath} (out of date)`);
    }
  };

  checkFile(BUNDLE_REL_PATH);
  for (const rel of PLUGIN_RUNTIME_FILES) {
    checkFile(path.posix.join(PLUGIN_ASSETS_REL_DIR, rel));
  }

  if (stale.length > 0) {
    console.error(
      `Bundled CLI artifacts do not match source files:\n${stale.map((item) => `  - ${item}`).join('\n')}\nRun: pnpm --filter loomwork build`,
    );
    process.exitCode = 1;
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
