import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/orca-plugin',
  projectDir: import.meta.dirname,
});
