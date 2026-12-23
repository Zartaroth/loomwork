import { createConfig } from '@loomwork/config/eslint';

export default createConfig({
  ignores: ['.orca/**', 'vendor/**', 'worker/**', 'panel/app.js', 'editor/app.js', 'dist/**'],
});
