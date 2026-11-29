import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  build: { target: ['chrome107', 'safari16.2'] },
  devtools: mode === 'android' ? false : { apply: 'serve' },
  plugins: [react()],
}))
