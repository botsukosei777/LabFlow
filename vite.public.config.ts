import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  return {
    base: './',
    plugins: [
      react(),
      {
        name: 'github-pages-spa-finalize',
        closeBundle() {
          const outDir = path.resolve(__dirname, 'dist-public');
          const srcHtml = path.join(outDir, 'public-schedule.html');
          const indexHtml = path.join(outDir, 'index.html');
          const fourOhFourHtml = path.join(outDir, '404.html');
          const noJekyll = path.join(outDir, '.nojekyll');

          if (fs.existsSync(srcHtml)) {
            fs.copyFileSync(srcHtml, indexHtml);
            fs.copyFileSync(srcHtml, fourOhFourHtml);
          }
          fs.writeFileSync(noJekyll, '');
        },
      },
    ],
    define: {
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
    build: {
      outDir: 'dist-public',
      emptyOutDir: true,
      rollupOptions: {
        input: path.resolve(__dirname, 'public-schedule.html'),
      },
    },
  };
});
