import js from '@eslint/js';
import parser from '@typescript-eslint/parser';
import globals from 'globals';

// Correctness checks complement strict TypeScript and the executable stock/security tests.
// Formatting and TypeScript dead-code policy are deliberately outside this baseline.
const correctness = {
  ...js.configs.recommended.rules,
  'no-empty': ['error', { allowEmptyCatch: true }],
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
};

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/.local/**', 'docs/evidence/**', 'blueprint/**', 'test-results/**', 'playwright-report/**'] },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node, ...globals.browser, ...globals.serviceworker } },
    rules: correctness,
  },
  {
    files: ['**/*.{ts,tsx,mts}'],
    languageOptions: { parser, ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } } },
    rules: {
      ...correctness,
      // Core versions misread TypeScript declarations/overloads; tsc checks these instead.
      'no-undef': 'off',
      'no-redeclare': 'off',
      'no-dupe-class-members': 'off',
      'no-unused-vars': 'off',
    },
  },
];
