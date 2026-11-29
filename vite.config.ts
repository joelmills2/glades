import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Served from https://<user>.github.io/glades/ in production
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/glades/' : '/',
  plugins: [react()],
}))
