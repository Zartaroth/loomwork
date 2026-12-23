import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/templates',
  projectDir: import.meta.dirname,
});
