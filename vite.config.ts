import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// Browsers only allow the mic on HTTPS (or localhost). "phone" mode serves the
// build to the local network with a self-signed certificate.
export default defineConfig(({ mode }) => ({
  base: './', // GitHub Pages serves this from /tuner/, not the root.
  plugins: mode === 'phone' ? [basicSsl()] : [],
  worker: { format: 'es' as const },
  server: { port: 5180 },
  preview: { host: mode === 'phone', port: mode === 'phone' ? 5443 : 5181, strictPort: true },
}));
