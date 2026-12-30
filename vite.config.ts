import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';

const pkg = JSON.parse(fs.readFileSync(path.resolve(__dirname, 'package.json'), 'utf-8'));
const appVersion = String(pkg.version || '3.1.0');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  return {
  plugins: [react()],
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(
      env.VITE_SUPABASE_URL || env.SUPABASE_URL || ''
    ),
    'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(
      env.VITE_SUPABASE_PUBLISHABLE_KEY || env.SUPABASE_PUBLISHABLE_KEY || ''
    ),
    'import.meta.env.VITE_PUBLIC_SITE_PASSCODE': JSON.stringify(
      env.VITE_PUBLIC_SITE_PASSCODE || env.PUBLIC_SITE_PASSCODE || ''
    ),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
    watch: {
      ignored: [
        '**/data/**',
        '**/*.db',
        '**/*.db-journal',
        '**/*.db-wal',
        '**/*.db-shm',
        '**/server/**',
        '**/release/**',
        '**/dist/**',
        '**/dist-public/**',
        '**/scratch/**',
        '**/test_extract/**',
        '**/.git/**',
      ],
    },
  },
  build: {
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        manualChunks: {
          'vendor-katex': ['katex', 'rehype-katex'],
          'vendor-markdown': ['@uiw/react-md-editor', 'remark-gfm', 'remark-math'],
          'vendor-calendar': ['react-big-calendar', 'date-fns'],
          'vendor-icons': ['lucide-react'],
        },
      },
    },
  },
  };
});
