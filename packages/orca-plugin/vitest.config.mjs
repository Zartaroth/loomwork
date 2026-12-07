import { createVitestConfig } from '@loomwork/config/vitest';

export default createVitestConfig({
  test: {
    include: ['src/**/*.test.ts'],
  },
});
