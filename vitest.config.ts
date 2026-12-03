import path from 'path'
import { defineConfig } from 'vitest/config'

// Unit tests for pure modules. Security-rules tests run separately on the Firebase
// emulators: see vitest.rules.config.ts and `npm run test:rules`.
export default defineConfig({
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'tests/unit/**/*.test.ts'],
  },
})
