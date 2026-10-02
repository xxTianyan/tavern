import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

// Each build gets an id. The page carries it, and the server hands out the id of what is
// installed (dist/version.json), so an open page can tell it is out of date.
const buildId = Date.now().toString(36);

function versionFile(): Plugin {
  return {
    name: 'version-file',
    apply: 'build',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: buildId }) });
    },
  };
}

export default defineConfig({
  root: 'web',
  plugins: [svelte(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(buildId) },
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    host: true,
    port: 5173,
    // xfwd passes on the phone's address, so the server does not mistake it for the computer itself.
    proxy: { '/api': { target: 'http://localhost:8000', xfwd: true } },
  },
});
