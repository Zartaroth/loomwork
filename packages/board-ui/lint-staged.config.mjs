import { createLintStaged } from '@loomwork/config/lint-staged';

export default createLintStaged({
  filter: '@loomwork/board-ui',
  projectDir: import.meta.dirname,
});
