import { createWriteStream, mkdirSync } from 'node:fs';
import { attachRooms } from './server/local.js';

export default {
  plugins: [
    {
      name: 'one-night-rooms',
      configureServer({ httpServer, middlewares }) {
        if (httpServer) attachRooms(httpServer);
        // Saves pictures taken by src/pictures.js, only while developing.
        middlewares.use('/__picture/', (request, response, next) => {
          const name = request.url.slice(1);
          if (request.method !== 'POST' || !/^[a-z0-9-]{1,40}$/.test(name)) return next();
          mkdirSync('pictures', { recursive: true });
          request.pipe(createWriteStream(`pictures/${name}.jpg`)).on('finish', () => response.end('saved'));
        });
      },
      // `npm run wifi` serves the finished game to the network, without the project files.
      configurePreviewServer({ httpServer, config }) {
        attachRooms(httpServer, { shared: Boolean(config.preview.host) });
      },
    },
  ],
  build: { chunkSizeWarningLimit: 1200 },
};
