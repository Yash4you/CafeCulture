import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
const api = 'http://127.0.0.1:' + (process.env.PORT || 4000)
export default defineConfig({
  envDir: '..',
  plugins: [react(), tailwindcss()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [{ name: 'motion', test: /node_modules\/(framer-motion|motion-dom|motion-utils)\// }],
        },
      },
    },
  },
  server: {
    proxy: {
      '/api': api,
      '/socket.io': { target: api, ws: true },
    },
  },
})
