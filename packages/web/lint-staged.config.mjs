import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/web',
  projectDir: import.meta.dirname,
});
