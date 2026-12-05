import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/', '.worktrees/', 'factory/', '.claude/'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.node },
    },
    rules: { 'no-unused-vars': ['error', { varsIgnorePattern: '^React$' }] },
  },
];
