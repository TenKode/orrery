import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'test-results', 'playwright-report', 'scratch'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      '@typescript-eslint/consistent-type-imports': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
  {
    // The engine is framework-free: it must run in tests, workers and the browser alike.
    files: ['src/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          { group: ['react', 'react-dom', 'react/*', 'zustand', 'zustand/*'], message: 'engine/ must not depend on UI frameworks.' },
          { group: ['**/os/**', '**/apps/**', '**/ui/**'], message: 'engine/ must not import from the UI layers.' },
        ],
      }],
      'no-restricted-globals': ['error', 'document', 'window', 'localStorage', 'fetch', 'WebSocket', 'XMLHttpRequest'],
    },
  },
  {
    // Tests may assert presence with `!`; a wrong assumption fails the test, which is the point.
    files: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'tests/**/*.ts'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    files: ['*.config.ts', 'tests/**/*.ts', 'scripts/**/*.{ts,mjs}', 'roblox/tools/**/*.{ts,mjs}'],
    languageOptions: { globals: globals.node },
  },
);
