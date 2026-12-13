import 'dotenv/config';
import http from 'http';
import express from 'express';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { createApiApp } from './server/app.ts';
import { attachLiveVoiceServer } from './server/liveVoice.ts';

async function startServer() {
  // 1. Create the shared Express API app (initializes SQLite & registers all /api/* routes)
  const app = createApiApp();

  // 2. Mount Vite dev middleware locally or serve compiled static SPA in production
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT) || 3000;
  const httpServer = http.createServer(app);
  attachLiveVoiceServer(httpServer);

  httpServer.on('error', (err) => {
    console.error('CampusPulse HTTP server error:', err);
    process.exit(1);
  });

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CampusPulse server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CampusPulse server:', err);
  process.exit(1);
});
