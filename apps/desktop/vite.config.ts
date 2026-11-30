import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Tauri serves this on a fixed port in dev and loads ../dist in release.
export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**'] },
  },
  build: {
    // WebView2 on Windows 10 1809+; no need to ship legacy syntax.
    target: 'chrome105',
    sourcemap: false,
  },
});
