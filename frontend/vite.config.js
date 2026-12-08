import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In development the frontend calls /api on its own origin and Vite forwards it to the backend,
// so no CORS setup is needed locally. Production builds use VITE_API_URL.
export default defineConfig({
  plugins: [react()],
  server: {
    proxy: { '/api': process.env.API_PROXY_TARGET || 'http://localhost:5001' },
  },
  preview: {
    proxy: { '/api': process.env.API_PROXY_TARGET || 'http://localhost:5001' },
  },
  build: {
    chunkSizeWarningLimit: 1100, // maplibre-gl alone is ~1 MB minified (296 kB gzipped) and already has its own chunk
    rollupOptions: {
      output: {
        // The map library is large and changes rarely: its own chunk caches separately.
        manualChunks: (id) => (id.includes('maplibre-gl') ? 'maplibre' : undefined),
      },
    },
  },
})
