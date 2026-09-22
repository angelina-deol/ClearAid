import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  test: {
    // DSP and analysis code is pure TypeScript, so tests need no simulated DOM.
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
})
