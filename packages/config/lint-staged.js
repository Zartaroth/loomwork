// @ts-check
import path from 'node:path';

const BATCH_SIZE = 20;

/**
 * @param {object} options
 * @param {string} options.filter Package name for `pnpm --filter` (e.g. `@loomwork/core`).
 * @param {string} options.projectDir Absolute path to the package (`import.meta.dirname`).
 */
export function createLintStaged({ filter, projectDir }) {
  const exec = `pnpm --filter ${filter} exec`;

  /** @param {string[]} files */
  const batches = (files) => {
    const relative = files.map((f) => JSON.stringify(path.relative(projectDir, f)));
    const result = [];
    for (let i = 0; i < relative.length; i += BATCH_SIZE) {
      result.push(relative.slice(i, i + BATCH_SIZE).join(' '));
    }
    return result;
  };

  return {
    ['src/**/*.{ts,tsx}']: /** @param {string[]} files */ (files) => [
      ...batches(files).map((batch) => `${exec} prettier --write ${batch}`),
      ...batches(files).map((batch) => `${exec} eslint --fix ${batch}`),
    ],
  };
}
