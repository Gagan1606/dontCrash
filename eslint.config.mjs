const globals = Object.fromEntries([
  'AbortSignal', 'Buffer', 'URL', 'console', 'fetch', 'process', 'setTimeout', 'clearTimeout',
].map((name) => [name, 'readonly']));

export default [
  {
    files: ['**/*.mjs'],
    ignores: ['node_modules/**'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals },
    rules: {
      'no-constant-condition': 'error',
      'no-debugger': 'error',
      'no-duplicate-imports': 'error',
      'no-unreachable': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
];
