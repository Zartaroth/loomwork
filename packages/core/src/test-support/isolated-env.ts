import { afterAll } from 'vitest';
import { createIsolatedEnv, type IsolatedEnv } from '@loomwork/config/test-env';

const tracked: IsolatedEnv[] = [];
let hookRegistered = false;

/**
 * Env for one CLI spawn, built from scratch (see `@loomwork/config/test-env`) and removed after
 * the test file finishes. Orca is absent: no core test needs it. `overrides` are the variables
 * the test sets on purpose (`INIT_CWD`, `LOOMWORK_ROLE`…); an `undefined` value is dropped.
 * `omit` names default variables to leave out.
 */
export function isolatedCoreEnv(
  overrides: NodeJS.ProcessEnv = {},
  omit: readonly string[] = [],
): Record<string, string> {
  if (!hookRegistered) {
    hookRegistered = true;
    afterAll(() => {
      for (const item of tracked.splice(0)) item.cleanup();
    });
  }
  const extra: Record<string, string> = {};
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) extra[key] = value;
  }
  const item = createIsolatedEnv({ extra, omit });
  tracked.push(item);
  return item.env;
}
