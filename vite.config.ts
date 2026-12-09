/// <reference types="vitest" />
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: mode === 'single' ? [viteSingleFile()] : [],
  build: { outDir: mode === 'single' ? 'dist-single' : 'dist' },
  // Exploratory playtest scripts are slow and print a lot: run them with PLAYTEST=1.
  test: { exclude: ['node_modules/**', ...(globalThis.process?.env.PLAYTEST ? [] : ['tests/playtest/**'])] },
}));
