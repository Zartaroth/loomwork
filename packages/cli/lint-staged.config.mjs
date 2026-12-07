import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: 'loomwork',
  projectDir: import.meta.dirname,
});
