import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    base: process.env.VITE_AVA_STATIC === '1' ? './' : '/',
    plugins: [
      react(),
      tailwindcss(),
      {
        name:'public-studio-accurate-metadata',
        transformIndexHtml(html) {
          if(process.env.VITE_AVA_FULL_LOCAL === '1') return html.replaceAll('استودیوی جامع تبدیل متن فارسی به گفتار هوش مصنوعی با اعراب‌گذاری هوشمند، واژه‌نامه تلفظ، طراحی صدا و ویرایشگر صوت','آوا استودیو مت‌استت؛ صدا، ویرایش متن، واژه‌نامه، پروژه و تدوین محلی');
          if(process.env.VITE_AVA_STATIC !== '1') return html;
          return html.replaceAll('استودیوی جامع تبدیل متن فارسی به گفتار هوش مصنوعی با اعراب‌گذاری هوشمند، واژه‌نامه تلفظ، طراحی صدا و ویرایشگر صوت',
            'تبدیل متن فارسی به گفتار روی دستگاه با دو گوینده و دریافت فایل WAV');
        },
      },
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    worker: { format: 'es' },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
