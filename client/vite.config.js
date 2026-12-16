import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'face-api', test: /node_modules\/face-api\.js/ },
            { name: 'react-vendor', test: /node_modules\/(react|react-dom|react-router-dom)/ },
          ],
        },
      },
    },
  },
  server: {
    host: true, // Listens on 0.0.0.0 so mobile/other devices connect via local network IP
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/health': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
      '/socket.io': {
        target: 'http://localhost:5000',
        ws: true,
        changeOrigin: true,
      },
    },
  },
})
