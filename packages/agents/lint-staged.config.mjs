import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/agents',
  projectDir: import.meta.dirname,
});
