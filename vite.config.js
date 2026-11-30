const { defineConfig } = require('vite');
const vue = require('@vitejs/plugin-vue');

module.exports = defineConfig({
  plugins: [vue()],
  root: 'frontend',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
  },
});
