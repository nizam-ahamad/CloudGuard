import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import legacy from '@vitejs/plugin-legacy'
import postcss from 'postcss'

function unwrapCssLayersPlugin() {
  return {
    name: 'cg-unwrap-css-layers',
    apply: 'build',
    enforce: 'post',
    async generateBundle(_, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'asset' && typeof item.fileName === 'string' && item.fileName.endsWith('.css')) {
          const cssStr = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
          const root = postcss.parse(cssStr);
          root.walkAtRules('layer', (atRule) => {
            if (atRule.nodes && atRule.nodes.length > 0) {
              atRule.replaceWith(atRule.nodes);
            } else {
              atRule.remove();
            }
          });
          item.source = root.toString();
        }
      }
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    legacy({
      targets: ['defaults', 'chrome >= 61', 'android >= 7', 'not IE 11'],
      modernPolyfills: true,
    }),
    unwrapCssLayersPlugin(),
  ],
  build: {
    target: 'es2015',
    cssTarget: 'chrome61',
  },
  server: {
    allowedHosts: true,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
      },
    },
  },
})
