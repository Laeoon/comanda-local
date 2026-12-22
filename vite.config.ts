import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base ensures assets work both on GitHub Pages subpaths and local previews
export default defineConfig({
  base: './',
  plugins: [react()],
});
