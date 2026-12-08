import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const staticShell = [
  'index.html',
  'manifest.webmanifest',
  'icons/krafto.svg',
  'icons/krafto-180.png',
  'icons/krafto-192.png',
  'icons/krafto-512.png'
];
const publicFiles = staticShell.filter(file => file !== 'index.html');

export default defineConfig({
  base: './',
  server: {
    port: 5174,
    strictPort: true,
    proxy: {
      '/api': process.env.KRAFTO_SERVICE_URL ?? 'http://127.0.0.1:4317'
    }
  },
  plugins: [{
    name: 'krafto-pwa-shell',
    apply: 'build',
    enforce: 'post',
    generateBundle(_, bundles) {
      const shell = [...new Set([...staticShell, ...Object.keys(bundles)])];
      const worker = readFileSync(new URL('./src/service-worker.js', import.meta.url), 'utf8');
      const digest = createHash('sha256').update(worker);
      for (const file of publicFiles) digest.update(readFileSync(new URL('public/' + file, import.meta.url)));
      for (const output of Object.values(bundles)) digest.update(output.type === 'asset' ? output.source : output.code);
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: `const version = ${JSON.stringify(digest.digest('hex').slice(0, 16))};\nconst shell = ${JSON.stringify(shell)};\n${worker}`
      });
    }
  }]
});
