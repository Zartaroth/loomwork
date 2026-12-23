import { existsSync } from 'node:fs';
import path from 'node:path';
import { buildCliBundle, BUNDLE_REL_PATH, CLI_ROOT } from './bundle.mjs';

// Integration and CLI-spawning tests run dist/loomwork.mjs. Under turbo the
// build task already produced it; when a package script is run directly on a
// fresh checkout it may be missing, so build it once instead of failing.
if (!existsSync(path.join(CLI_ROOT, BUNDLE_REL_PATH))) {
  await buildCliBundle();
}
