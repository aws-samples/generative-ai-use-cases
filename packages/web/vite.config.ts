/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { nodePolyfills } from 'vite-plugin-node-polyfills';
import { VitePWA } from 'vite-plugin-pwa';
import { visualizer } from 'rollup-plugin-visualizer';
import webfontDownload from 'vite-plugin-webfont-dl';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          echarts: ['echarts'],
        },
      },
      plugins: [
        mode === 'analyze' &&
          visualizer({
            open: true,
            filename: 'dist/stats.html',
            gzipSize: true,
            brotliSize: true,
          }),
      ],
    },
  },
  resolve: { alias: { './runtimeConfig': './runtimeConfig.browser' } },
  plugins: [
    react(),
    svgr(),
    nodePolyfills({
      globals: {
        Buffer: true,
        process: true,
      },
    }),
    webfontDownload(),
    VitePWA({
      strategies: 'generateSW',
      registerType: 'autoUpdate',
      devOptions: {
        enabled: true,
      },
      injectRegister: 'auto',
      workbox: {
        globDirectory: 'dist',
        // GeoJSON intentionally excluded from precache (geojson/ is ~9MB total)
        globPatterns: ['**/*.{js,css,html,ico,png,svg}'],
        swDest: 'dist/sw.js',
        maximumFileSizeToCacheInBytes: 5000000,
      },
      manifest: {
        name: 'Generative AI Use Cases',
        short_name: 'GenU',
        description:
          'Application Implementation of Business Use Cases Utilizing Generative AI',
        start_url: '/',
        display: 'minimal-ui',
        theme_color: '#232F3E',
        background_color: '#FFFFFF',
        icons: [
          {
            src: '/images/aws_icon_192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: '/images/aws_icon_192_maskable.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: '/images/aws_icon_512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: '/images/aws_icon_512_maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
    }),
  ],
  test: {
    // Keep memory bounded when several worktrees run tests at the same time
    // (the default is the number of CPU cores minus one). Override with
    // `--maxWorkers`.
    maxWorkers: 4,
    projects: [
      {
        extends: true,
        test: {
          name: 'use-case-builder',
          include: ['tests/use-case-builder/**/*.test.{ts,tsx}'],
          environment: 'node',
        },
      },
      {
        extends: true,
        test: {
          name: 'web-ui',
          include: [
            'tests/components/**/*.test.{ts,tsx}',
            'tests/hooks/**/*.test.{ts,tsx}',
            'tests/prompts/**/*.test.{ts,tsx}',
            'tests/utils/**/*.test.{ts,tsx}',
          ],
          environment: 'jsdom',
          globals: true,
          setupFiles: [],
          // `novel` (used by the Writer) imports CSS modules through
          // react-tweet; Node cannot load them unless Vite transforms them.
          server: { deps: { inline: [/node_modules\/novel\//] } },
        },
      },
    ],
  },
}));
