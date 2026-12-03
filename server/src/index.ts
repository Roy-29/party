import 'dotenv/config';
import http from 'node:http';
import cors from 'cors';
import express from 'express';
import { Server } from 'socket.io';
import { handleDriveStreamRequest } from './driveProxy.js';
import { RoomStore } from './roomStore.js';
import { registerWatchPartySocket } from './socketHandler.js';

const PORT = Number(process.env.PORT || 4000);
const RAW_CLIENT_ORIGIN = process.env.CLIENT_ORIGIN?.trim();
const ALLOWED_ORIGINS =
  RAW_CLIENT_ORIGIN && RAW_CLIENT_ORIGIN !== '*'
    ? RAW_CLIENT_ORIGIN.split(',')
        .map((o) => o.trim())
        .filter(Boolean)
    : null;

const app = express();
app.use(
  cors({
    origin: ALLOWED_ORIGINS ?? true,
    credentials: true,
  }),
);
app.use(express.json());

const store = new RoomStore();

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'syncstream-server',
    activeRooms: store.getRoomCount(),
    timestamp: Date.now(),
  });
});

app.get('/api/drive/stream', (req, res) => {
  void handleDriveStreamRequest(req, res, { maxChunkBytes: 4 * 1024 * 1024 });
});

app.get('/api/drive/check', (req, res) => {
  void handleDriveStreamRequest(req, res);
});

app.get('/api/rooms/:roomId', (req, res) => {
  const snapshot = store.getRoomSnapshot(req.params.roomId);
  if (!snapshot) {
    res.status(404).json({ ok: false, error: 'Room not found' });
    return;
  }
  res.json({
    ok: true,
    roomId: snapshot.roomId,
    participantCount: snapshot.participants.length,
    isFull: snapshot.participants.length >= 2,
  });
});

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: ALLOWED_ORIGINS ?? true,
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingInterval: 10_000,
  pingTimeout: 15_000,
});

registerWatchPartySocket(io, store);

const cleanupTimer = setInterval(() => {
  store.cleanupExpiredRooms();
}, 60_000);
cleanupTimer.unref();

server.listen(PORT, () => {
  console.log(`SyncStream server listening on http://localhost:${PORT}`);
});
