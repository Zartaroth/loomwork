import { createConfig } from '@loomwork/config/eslint';

export default createConfig({
  ignores: ['.orca/**', 'vendor/**', 'panel/app.js', 'editor/app.js', 'dist/**'],
});
