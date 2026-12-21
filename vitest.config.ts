import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Tests may point the authorization origin at a local fake backend.
  define: { __DEV_BUILD__: 'true' },
  test: {
    include: ['tests/**/*.test.ts'],
  },
})
