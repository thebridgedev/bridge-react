import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
	plugins: [react()],
	resolve: { dedupe: ['react', 'react-dom', '@nebulr-group/bridge-auth-core'] },
	server: { host: '0.0.0.0', port: 3001, strictPort: true },
	preview: { host: '0.0.0.0', port: 3001, strictPort: true },
});
