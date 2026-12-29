import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

const PROFILE_FILE = path.resolve(process.cwd(), '.demir-sahil-profile.json');

function demirSahilProfilePersistencePlugin(): Plugin {
  return {
    name: 'demir-sahil-profile-persistence',
    configureServer(server) {
      server.middlewares.use('/__demir_profile', (req, res) => {
        if (req.method === 'GET') {
          try {
            if (!fs.existsSync(PROFILE_FILE)) {
              res.statusCode = 204;
              res.end();
              return;
            }
            const raw = fs.readFileSync(PROFILE_FILE, 'utf-8');
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Cache-Control', 'no-store');
            res.statusCode = 200;
            res.end(raw);
          } catch {
            res.statusCode = 500;
            res.end('{}');
          }
          return;
        }
        if (req.method === 'POST') {
          const chunks: Buffer[] = [];
          let total = 0;
          req.on('data', (chunk: Buffer) => {
            total += chunk.length;
            if (total <= 16_384) chunks.push(chunk);
          });
          req.on('end', () => {
            try {
              if (total > 16_384) {
                res.statusCode = 413;
                res.end();
                return;
              }
              const body = Buffer.concat(chunks).toString('utf-8');
              const parsed = JSON.parse(body) as unknown;
              if (!parsed || typeof parsed !== 'object') {
                res.statusCode = 400;
                res.end();
                return;
              }
              const tmp = `${PROFILE_FILE}.tmp`;
              fs.writeFileSync(tmp, JSON.stringify(parsed, null, 2), 'utf-8');
              fs.renameSync(tmp, PROFILE_FILE);
              res.setHeader('Content-Type', 'application/json');
              res.statusCode = 200;
              res.end('{"ok":true}');
            } catch {
              res.statusCode = 400;
              res.end('{"ok":false}');
            }
          });
          return;
        }
        res.statusCode = 405;
        res.end();
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [demirSahilProfilePersistencePlugin()],
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 4096,
    // @dimforge/rapier3d-compat embeds its compiled WASM binary (~4.3 MB raw / ~1.67 MB gzip).
    chunkSizeWarningLimit: 4500,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'vendor-three',
              test: /node_modules\/three/,
            },
            {
              name: 'vendor-rapier',
              test: /node_modules\/@dimforge\/rapier3d-compat/,
            },
            {
              name: 'vendor-recast',
              test: /node_modules\/(@recast-navigation|recast-navigation)/,
            },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    exclude: [
      '@dimforge/rapier3d-compat',
      'recast-navigation',
      '@recast-navigation/core',
      '@recast-navigation/generators',
    ],
  },
});
