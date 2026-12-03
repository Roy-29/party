import http from 'node:http';
import { Server } from 'socket.io';
import { RoomStore } from '../server/src/roomStore.js';
import { registerWatchPartySocket } from '../server/src/socketHandler.js';

const store = new RoomStore();
const server = http.createServer((req, res) => {
  if (!req.url?.startsWith('/api/socket-io')) {
    res.statusCode = 404;
    res.end('Not found');
  }
});

const io = new Server(server, {
  path: '/api/socket-io',
  addTrailingSlash: false,
  cors: {
    origin: true,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingInterval: 10_000,
  pingTimeout: 15_000,
});

registerWatchPartySocket(io, store);

export default server;
