import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/github',
  projectDir: import.meta.dirname,
});
