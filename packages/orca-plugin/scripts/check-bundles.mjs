import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUNDLE_OUTPUTS, buildAllBundles, PLUGIN_ROOT } from './bundle.mjs';

const tempDir = mkdtempSync(path.join(os.tmpdir(), 'orca-backlog-bundle-check-'));

try {
  await buildAllBundles(tempDir);

  const staleFiles = [];
  for (const relPath of BUNDLE_OUTPUTS) {
    const versionedPath = path.join(PLUGIN_ROOT, relPath);
    const freshPath = path.join(tempDir, relPath);

    if (!existsSync(versionedPath)) {
      staleFiles.push(`${relPath} (does not exist in the versioned tree)`);
      continue;
    }

    const versionedBytes = readFileSync(versionedPath);
    const freshBytes = readFileSync(freshPath);
    if (!versionedBytes.equals(freshBytes)) {
      staleFiles.push(`${relPath} (desactualizado respecto a las fuentes)`);
    }
  }

  if (staleFiles.length > 0) {
    console.error(
      `Los artefactos empaquetados de @loomwork/orca-plugin no coinciden con las fuentes:\n` +
        staleFiles.map((item) => `  - ${item}`).join('\n') +
        `\nEjecuta: pnpm --filter @loomwork/orca-plugin run build`,
    );
    process.exitCode = 1;
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
