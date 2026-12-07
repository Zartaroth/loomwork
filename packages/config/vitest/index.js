import { defineConfig, mergeConfig } from 'vitest/config';

/**
 * Shared Vitest configuration for Loomwork packages.
 *
 * @param {import('vitest/config').ViteUserConfig} [overrides]
 */
export function createVitestConfig(overrides = {}) {
  return mergeConfig(
    defineConfig({
      test: {
        environment: 'node',
        include: ['src/**/*.{test,spec}.{ts,tsx}'],
        restoreMocks: true,
      },
    }),
    overrides,
  );
}
