import js from '@eslint/js';
import prettierConfig from 'eslint-config-prettier';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const PROJECT_IGNORES = [
  'dist/**',
  'release/**',
  'node_modules/**',
  'resources/bin/**',
  '.cache/**',
  'coverage/**',
  'licenses/**',
  'package-lock.json',
];

const COMMON_TS_RULES = {
  eqeqeq: 'warn',
  'prefer-const': 'warn',
  'no-duplicate-imports': 'warn',
  'no-console': 'off',
  'no-unused-vars': 'off',
  '@typescript-eslint/no-unused-vars': [
    'warn',
    {
      argsIgnorePattern: '^_',
      varsIgnorePattern: '^_',
    },
  ],
  '@typescript-eslint/no-explicit-any': 'off',
  '@typescript-eslint/no-var-requires': 'off',
  '@typescript-eslint/no-require-imports': 'off',
};

export default [
  {
    ignores: PROJECT_IGNORES,
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/main/**/*.ts', 'src/core/**/*.ts', 'src/types/**/*.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2024,
      },
    },
    rules: {
      ...COMMON_TS_RULES,
    },
  },
  {
    files: ['src/renderer/**/*.ts'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.es2024,
      },
    },
    rules: {
      ...COMMON_TS_RULES,
    },
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.es2024,
      },
    },
    rules: {
      'no-console': 'off',
    },
  },
  prettierConfig,
];
