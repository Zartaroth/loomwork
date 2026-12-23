import { createVitestConfig } from './vitest/index.js';

export default createVitestConfig({
  test: {
    include: ['eslint/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
});
