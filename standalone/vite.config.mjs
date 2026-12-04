import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {readFile} from 'node:fs/promises';
import {writeOfflineWorker} from './offline-shell.mjs';

export default defineConfig(({mode}) => {
  // Vinext serves its own online HTML. Build a static React entry for offline
  // launches using the same account provider as the online site.
  const cloud = mode === 'cloud-offline';
  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    publicDir: '../public',
    base: cloud ? '/offline-client/' : '/',
    plugins: [react(), {
      name: 'choir-offline-shell',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          if (!cloud) return html;
          return html.replace('window.CHOIR_LOCAL=true', 'window.CHOIR_LOCAL=false')
            .replaceAll('/offline-client/icon', '/icon')
            .replaceAll('/offline-client/manifest.webmanifest', '/manifest.webmanifest');
        }
      },
      async writeBundle({dir}) {
        const root = cloud ? dirname(dir) : dir;
        const html = await readFile(join(dir, 'index.html'), 'utf8');
        const bundles = cloud ? ['offline-client/assets', '_next/static'] : ['assets'];
        await writeOfflineWorker(root, html, bundles);
      }
    }],
    resolve: {alias: {'@': fileURLToPath(new URL('..', import.meta.url))}},
    build: {
      outDir: cloud ? '../dist/client/offline-client' : '../dist-local/client',
      copyPublicDir: !cloud,
      emptyOutDir: true
    }
  };
});
