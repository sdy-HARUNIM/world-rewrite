import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { accessDataSha256 } from './src/data/access/version.ts';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const access = readFileSync(new URL('./src/data/access/access_payload.json', import.meta.url));
if (createHash('sha256').update(access).digest('hex') !== accessDataSha256) {
  throw new Error('Official access payload checksum mismatch');
}

export default defineConfig({
  base: '/world-rewrite/',
  define: { 'import.meta.env.VITE_BUILD_SHA': JSON.stringify(process.env.GITHUB_SHA ?? '') },
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}'],
  },
});
