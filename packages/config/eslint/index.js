import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const MAX_LINES = 450;

/**
 * Shared ESLint flat configuration for Loomwork packages.
 *
 * @param {object} [options]
 * @param {string[]} [options.ignores] Extra files to ignore.
 * @param {string[]} [options.generated] Generated files exempt from `max-lines`.
 */
export function createConfig({ ignores = [], generated = [] } = {}) {
  return tseslint.config(
    {
      ignores: ['**/dist/**', '**/node_modules/**', '**/coverage/**', '**/.turbo/**', ...ignores],
    },
    js.configs.recommended,
    ...tseslint.configs.recommended,
    {
      files: ['**/*.{ts,tsx,js,jsx,mjs}'],
      languageOptions: {
        ecmaVersion: 2023,
        sourceType: 'module',
        globals: { ...globals.browser, ...globals.es2023 },
      },
      linterOptions: { reportUnusedDisableDirectives: 'error' },
      rules: {
        'max-lines': ['error', { max: MAX_LINES }],
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
        eqeqeq: ['error', 'always'],
        'no-console': ['error', { allow: ['warn', 'error'] }],
      },
    },
    ...(generated.length > 0
      ? [
          {
            files: generated,
            rules: { 'max-lines': 'off' },
          },
        ]
      : []),
    {
      files: ['*.config.{js,mjs,ts}', 'eslint/**', 'vitest/**', 'scripts/**', '*.js', '*.mjs'],
      languageOptions: { globals: { ...globals.node } },
      rules: { 'no-console': 'off' },
    },
    prettier,
  );
}

export default createConfig;
