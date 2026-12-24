import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// Replaces react-scripts (unmaintained). Keeps its conventions: port 3000,
// output in build/, REACT_APP_* variables and JSX in .js files.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'REACT_APP_');
  return {
    plugins: [react({ include: /\.(js|jsx)$/ })],
    define: {
      // Only this one variable is exposed to the browser. Unset falls back to the default in the code.
      'process.env.REACT_APP_API_URL': JSON.stringify(env.REACT_APP_API_URL || ''),
    },
    esbuild: { loader: 'jsx', include: /src[\\/].*\.jsx?$/, exclude: [] },
    optimizeDeps: { esbuildOptions: { loader: { '.js': 'jsx' } } },
    server: {
      port: 3000,
      strictPort: true,
      proxy: { '/api': 'http://localhost:5001' },
    },
    preview: { port: 3000 },
    build: { outDir: 'build', assetsDir: 'static' },
  };
});
