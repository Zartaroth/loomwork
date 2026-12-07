import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/core',
  projectDir: import.meta.dirname,
});
