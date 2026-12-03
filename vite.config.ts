import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from 'tailwindcss';
import autoprefixer from 'autoprefixer';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const accountId = (
    env.CLOUDFLARE_ACCOUNT_ID ||
    env.VITE_CLOUDFLARE_ACCOUNT_ID ||
    ''
  ).trim();
  const apiToken = (
    env.CLOUDFLARE_API_TOKEN ||
    env.VITE_CLOUDFLARE_API_TOKEN ||
    env.VITE_CLOUDFLARE_R2_API_TOKEN ||
    env.CLOUDFLARE_R2_API_TOKEN ||
    ''
  ).trim();
  const r2Bucket = (
    env.CLOUDFLARE_R2_BUCKET_NAME ||
    env.VITE_CLOUDFLARE_R2_BUCKET_NAME ||
    env.CLOUDFLARE_R2_BUCKET ||
    env.VITE_CLOUDFLARE_R2_BUCKET ||
    'tickmint-case-data'
  ).trim();
  const d1DatabaseId = (
    env.CLOUDFLARE_D1_DATABASE_ID ||
    env.VITE_CLOUDFLARE_D1_DATABASE_ID ||
    ''
  ).trim();

  return {
    plugins: [react()],
    css: {
      postcss: {
        plugins: [tailwindcss(), autoprefixer()],
      },
    },
    server: {
      port: 3000,
      open: false,
      proxy: {
        '/api/cloudflare': {
          target: 'https://api.cloudflare.com/client/v4',
          changeOrigin: true,
          rewrite: (path) => {
            const stripped = path.replace(/^\/api\/cloudflare/, '');
            if (stripped === '/d1/query' && accountId && d1DatabaseId) {
              return `/accounts/${accountId}/d1/database/${d1DatabaseId}/query`;
            }
            if (stripped.startsWith('/r2/objects/') && accountId && r2Bucket) {
              const objKey = stripped.slice('/r2/objects/'.length);
              return `/accounts/${accountId}/r2/buckets/${r2Bucket}/objects/${objKey}`;
            }
            return stripped;
          },
          configure: (proxy) => {
            proxy.on('proxyReq', (proxyReq) => {
              if (apiToken && !proxyReq.getHeader('authorization')) {
                proxyReq.setHeader('Authorization', `Bearer ${apiToken}`);
              }
            });
          },
        },
      },
      warmup: {
        clientFiles: ['./src/main.tsx', './src/App.tsx'],
      },
    },
    build: {
      target: 'esnext',
      minify: 'esbuild',
      cssCodeSplit: true,
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('lightweight-charts')) {
                return 'vendor-chart';
              }
              if (id.includes('react') || id.includes('react-dom')) {
                return 'vendor-react';
              }
              if (id.includes('lucide-react')) {
                return 'vendor-icons';
              }
              if (id.includes('pako')) {
                return 'vendor-pako';
              }
              return 'vendor-utils';
            }
            return undefined;
          },
        },
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        '@tanstack/react-query',
        'lightweight-charts',
        'lucide-react',
        'pako',
        'clsx',
        'tailwind-merge',
      ],
    },
  };
});
