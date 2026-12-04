import vue from '@vitejs/plugin-vue'
import vuetify from 'vite-plugin-vuetify'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [vue(), vuetify()],
  server: {
    host: true,
    port: 5173,
    proxy: { '/api': process.env.POND_API_URL ?? 'http://localhost:3210' },
  },
  // The packages bundled into the web app ask that their licences travel with it. The production
  // image copies this report (dist/.vite/license.md) beside deploy/THIRD_PARTY_NOTICES.md.
  build: { license: true },
  test: { environment: 'happy-dom', server: { deps: { inline: ['vuetify'] } } },
})
