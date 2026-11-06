import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

// Libraries that only exist on Android/iOS. Shared app code reaches them through
// `*.native.ts` adapters so the web build never imports them (TRD FR-WEB-2, §5.6).
const NATIVE_ONLY_MODULES = [
  'expo-secure-store',
  'expo-haptics',
  'expo-contacts',
  'expo-notifications',
  'expo-sharing',
  'expo-file-system',
  'expo-local-authentication',
  '@react-native-google-signin/google-signin',
  'react-native-mmkv',
  'react-native-google-mobile-ads',
  'react-native-purchases',
  'react-native-view-shot',
];

export default defineConfig(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/.expo/**',
      'apps/app/web-build/**',
      'apps/admin/.next/**',
      'apps/admin/next-env.d.ts',
      'apps/app/expo-env.d.ts',
      'apps/app/android/**',
      'apps/app/ios/**',
      'docs/**',
      // /brag-slim's local output (git-ignored): its render scripts and pages, not app code.
      'brag-output*/**',
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['apps/app/**/*.{ts,tsx}'],
    ignores: ['apps/app/**/*.native.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'no-restricted-imports': [
        'error',
        {
          paths: NATIVE_ONLY_MODULES.map((name) => ({
            name,
            message: 'Native-only module: import it from a *.native.ts adapter (TRD FR-WEB-2).',
          })),
        },
      ],
    },
  },
  {
    // The web app's service worker, served as it is (step 2.5c).
    files: ['apps/app/public/**/*.js'],
    languageOptions: { globals: { ...globals.serviceworker } },
  },
  {
    // The admin console (Next.js): server and browser code side by side.
    files: ['apps/admin/**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
);
