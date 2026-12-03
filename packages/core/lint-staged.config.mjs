import { createLintStaged } from '@fivold/config/lint-staged';

export default createLintStaged({
  filter: '@fivold/backlog',
  projectDir: import.meta.dirname,
});
