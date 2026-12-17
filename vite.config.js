import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// A stamp for this build. The page compares it with /version.json to know
// when a newer build is live (src/utils/freshBuild.js).
// eslint-disable-next-line no-undef
const BUILD = `${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}-${process.env.GITHUB_SHA?.slice(0, 7) || 'local'}`

const versionFile = () => ({
  name: 'kap-version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD }) })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), versionFile()],
  base: "/",
  define: { __KAP_BUILD__: JSON.stringify(BUILD) },
  build: {
    rollupOptions: {
      output: {
        // Libraries in their own files: they rarely change, so browsers keep
        // them between deploys and only download our own code again.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined
          if (/node_modules\/(@firebase|firebase)\//.test(id)) return 'vendor-firebase'
          if (/node_modules\/(react|react-dom|react-router|react-router-dom|scheduler)\//.test(id)) return 'vendor-react'
          return undefined
        },
      },
    },
  },
})
