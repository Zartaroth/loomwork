import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GENERATED_REL_PATH, PACKAGE_ROOT, renderSkillsModule } from './bundle.mjs';

const FIX_HINT = 'Run: pnpm --filter @loomwork/agents run build';

/**
 * Rebuilds the module in memory and compares it with the committed one.
 * @param {string} [packageRoot]
 * @returns {Promise<{ ok: boolean; message: string }>}
 */
export async function checkSkillsModule(packageRoot = PACKAGE_ROOT) {
  const builtPath = path.join(packageRoot, GENERATED_REL_PATH);
  if (!existsSync(builtPath)) {
    return {
      ok: false,
      message: `bundle:check — missing generated module ${GENERATED_REL_PATH}.\n${FIX_HINT}`,
    };
  }
  const fresh = await renderSkillsModule(packageRoot);
  if (readFileSync(builtPath, 'utf8') !== fresh) {
    return {
      ok: false,
      message: `bundle:check — ${GENERATED_REL_PATH} is out of date with skills/.\n${FIX_HINT}`,
    };
  }
  return { ok: true, message: 'bundle:check — embedded skills module is up to date.' };
}

const isDirectRun =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const result = await checkSkillsModule();
  if (!result.ok) {
    console.error(result.message);
    process.exitCode = 1;
  }
}
