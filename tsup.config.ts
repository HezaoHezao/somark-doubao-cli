import { defineConfig } from 'tsup'

/**
 * A release build only talks to the official SoMark sites. `npm run build:dev` (tsup --env.DEV_BUILD 1) builds a
 * development binary that also honours SOMARK_AUTH_ORIGIN, for testing against a test deployment. Never publish it.
 */
export default defineConfig(options => ({
  // The shebang is already in the source file.
  entry: { cli: 'src/cli/index.ts' },
  format: ['esm'],
  dts: false,
  clean: true,
  external: ['@hyzyla/pdfium', '@napi-rs/keyring'],
  outExtension: () => ({ js: '.mjs' }),
  define: { __DEV_BUILD__: JSON.stringify(options.env?.DEV_BUILD === '1') },
}))
