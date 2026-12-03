import { defineConfig } from 'vitest/config'

// Security-rules tests. They need the Firestore and Storage emulators, so run them with
// `npm run test:rules`, which starts the emulators first.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.ts'],
    // Both files share one pair of emulators and clear them between tests.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
})
