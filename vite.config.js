import { attachRooms } from './server/local.js';

export default {
  plugins: [
    {
      name: 'one-night-rooms',
      configureServer({ httpServer }) {
        if (httpServer) attachRooms(httpServer);
      },
      // `npm run wifi` serves the finished game to the network, without the project files.
      configurePreviewServer({ httpServer, config }) {
        attachRooms(httpServer, { shared: Boolean(config.preview.host) });
      },
    },
  ],
  build: { chunkSizeWarningLimit: 1200 },
};
