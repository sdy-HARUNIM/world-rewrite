import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  base: '/world-rewrite/',
  define: { 'import.meta.env.VITE_BUILD_SHA': JSON.stringify(process.env.GITHUB_SHA ?? '') },
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
