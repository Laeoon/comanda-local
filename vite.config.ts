import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Relative base ensures assets work both on GitHub Pages subpaths and local previews
export default defineConfig({
  base: './',
  plugins: [react()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'firebase-firestore', test: /node_modules[\\/]@?firebase[\\/]firestore/ },
            { name: 'firebase-auth', test: /node_modules[\\/]@?firebase[\\/]auth/ },
            { name: 'firebase-core', test: /node_modules[\\/]@?firebase[\\/]/ },
            { name: 'vendor-react', test: /node_modules[\\/]react(-dom)?[\\/]/ },
          ],
        },
      },
    },
  },
});
