import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: '/pokemon_tcg_collector/',
  plugins: [react()],
});
