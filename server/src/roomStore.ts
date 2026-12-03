import crypto from 'node:crypto';
import type {
  ChatMessage,
  MediaSourceState,
  Participant,
  ParticipantRole,
  PlaybackState,
  RoomStateSnapshot,
} from './types.js';

export const MAX_ROOM_PARTICIPANTS = 2;
export const DISCONNECT_GRACE_MS = 30_000;
export const EMPTY_ROOM_TTL_MS = 5 * 60_000;
const MAX_CHAT_MESSAGES = 100;
const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface InternalRoom {
  roomId: string;
  createdAt: number;
  participants: Participant[];
  media: MediaSourceState | null;
  playback: PlaybackState;
  messages: ChatMessage[];
  emptySince: number | null;
}

export function normalizeRoomId(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function computeLiveTime(playback: PlaybackState, now = Date.now()): number {
  if (!playback.isPlaying) {
    return Math.max(0, playback.currentTime);
  }
  const elapsedSec = Math.max(0, (now - playback.updatedAt) / 1000);
  return Math.max(0, playback.currentTime + elapsedSec * playback.playbackRate);
}

export class RoomStore {
  private readonly rooms = new Map<string, InternalRoom>();

  private generateRoomCode(): string {
    for (let attempt = 0; attempt < 20; attempt++) {
      let code = '';
      for (let i = 0; i < 6; i++) {
        const idx = crypto.randomInt(0, ROOM_CODE_ALPHABET.length);
        code += ROOM_CODE_ALPHABET[idx];
      }
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    return crypto.randomBytes(4).toString('hex').toUpperCase();
  }

  private pruneExpiredParticipants(room: InternalRoom, now: number): void {
    room.participants = room.participants.filter((p) => {
      if (p.connected) return true;
      if (p.disconnectedAt === null) return true;
      return now - p.disconnectedAt < DISCONNECT_GRACE_MS;
    });

    // Ensure at least one remaining participant is host if host left permanently
    if (room.participants.length > 0 && !room.participants.some((p) => p.role === 'host')) {
      room.participants[0].role = 'host';
    }
  }

  private toSnapshot(room: InternalRoom, now = Date.now()): RoomStateSnapshot {
    return {
      roomId: room.roomId,
      createdAt: room.createdAt,
      participants: room.participants.map((p) => ({ ...p })),
      media: room.media ? { ...room.media } : null,
      playback: {
        isPlaying: room.playback.isPlaying,
        currentTime: computeLiveTime(room.playback, now),
        playbackRate: room.playback.playbackRate,
        updatedAt: now,
      },
      messages: room.messages.map((m) => ({ ...m })),
    };
  }

  createRoom(displayName: string, clientId: string, socketId: string, now = Date.now()): {
    roomState: RoomStateSnapshot;
    role: ParticipantRole;
  } {
    const cleanName = displayName.trim().slice(0, 32) || 'Host';
    const roomId = this.generateRoomCode();

    const host: Participant = {
      clientId,
      socketId,
      displayName: cleanName,
      role: 'host',
      connected: true,
      joinedAt: now,
      disconnectedAt: null,
    };

    const room: InternalRoom = {
      roomId,
      createdAt: now,
      participants: [host],
      media: null,
      playback: {
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
        updatedAt: now,
      },
      messages: [
        {
          id: crypto.randomUUID(),
          senderName: 'SyncStream',
          senderRole: 'system',
          text: `${cleanName} created room ${roomId}. Share the invite link with one friend.`,
          timestamp: now,
        },
      ],
      emptySince: null,
    };

    this.rooms.set(roomId, room);
    return {
      roomState: this.toSnapshot(room, now),
      role: 'host',
    };
  }

  joinRoom(
    rawRoomId: string,
    displayName: string,
    clientId: string,
    socketId: string,
    now = Date.now(),
  ): { ok: true; roomState: RoomStateSnapshot; role: ParticipantRole; reconnected: boolean } | { ok: false; error: string } {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) {
      return { ok: false, error: 'Please enter a valid room code.' };
    }

    const room = this.rooms.get(roomId);
    if (!room) {
      return { ok: false, error: `Room "${roomId}" was not found or has expired.` };
    }

    this.pruneExpiredParticipants(room, now);
    const cleanName = displayName.trim().slice(0, 32) || 'Friend';

    // Reconnecting same clientId
    const existing = room.participants.find((p) => p.clientId === clientId);
    if (existing) {
      existing.socketId = socketId;
      existing.displayName = cleanName;
      existing.connected = true;
      existing.disconnectedAt = null;
      room.emptySince = null;
      return {
        ok: true,
        roomState: this.toSnapshot(room, now),
        role: existing.role,
        reconnected: true,
      };
    }

    // Check capacity (if 1 connected and 1 stale disconnected slot, allow replacement only if expired;
    // pruneExpiredParticipants already removed expired ones, so check active length)
    if (room.participants.length >= MAX_ROOM_PARTICIPANTS) {
      const disconnectedSlot = room.participants.find((p) => !p.connected);
      if (disconnectedSlot) {
        return {
          ok: false,
          error: 'Room currently has a friend reconnecting. Try again in a few seconds.',
        };
      }
      return {
        ok: false,
        error: 'This Watch Party room is full (2/2 friends already connected).',
      };
    }

    const hasHost = room.participants.some((p) => p.role === 'host');
    const role: ParticipantRole = hasHost ? 'guest' : 'host';

    const participant: Participant = {
      clientId,
      socketId,
      displayName: cleanName,
      role,
      connected: true,
      joinedAt: now,
      disconnectedAt: null,
    };

    room.participants.push(participant);
    room.emptySince = null;
    this.appendMessage(room, {
      id: crypto.randomUUID(),
      senderName: 'SyncStream',
      senderRole: 'system',
      text: `${cleanName} joined the Watch Party.`,
      timestamp: now,
    });

    return {
      ok: true,
      roomState: this.toSnapshot(room, now),
      role,
      reconnected: false,
    };
  }

  /**
   * Restores a room after a server restart or serverless instance recycle,
   * or joins normally if the room already exists.
   */
  restoreRoom(
    rawRoomId: string,
    displayName: string,
    clientId: string,
    socketId: string,
    seed?: { media?: MediaSourceState | null; playback?: PlaybackState | null },
    now = Date.now(),
  ): { ok: true; roomState: RoomStateSnapshot; role: ParticipantRole; reconnected: boolean } | { ok: false; error: string } {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId || roomId.length < 4 || roomId.length > 12) {
      return { ok: false, error: 'Invalid room code.' };
    }

    if (this.rooms.has(roomId)) {
      return this.joinRoom(roomId, displayName, clientId, socketId, now);
    }

    const cleanName = displayName.trim().slice(0, 32) || 'Host';
    const participant: Participant = {
      clientId,
      socketId,
      displayName: cleanName,
      role: 'host',
      connected: true,
      joinedAt: now,
      disconnectedAt: null,
    };

    const seedPlayback = seed?.playback;
    const restoredPlayback: PlaybackState = seedPlayback
      ? {
          isPlaying: Boolean(seedPlayback.isPlaying),
          currentTime: computeLiveTime(seedPlayback, now),
          playbackRate:
            typeof seedPlayback.playbackRate === 'number' && Number.isFinite(seedPlayback.playbackRate)
              ? Math.min(4, Math.max(0.25, seedPlayback.playbackRate))
              : 1,
          updatedAt: now,
        }
      : {
          isPlaying: false,
          currentTime: 0,
          playbackRate: 1,
          updatedAt: now,
        };

    const room: InternalRoom = {
      roomId,
      createdAt: now,
      participants: [participant],
      media: seed?.media ? { ...seed.media } : null,
      playback: restoredPlayback,
      messages: [
        {
          id: crypto.randomUUID(),
          senderName: 'SyncStream',
          senderRole: 'system',
          text: `${cleanName} restored room ${roomId}.`,
          timestamp: now,
        },
      ],
      emptySince: null,
    };

    this.rooms.set(roomId, room);
    return {
      ok: true,
      roomState: this.toSnapshot(room, now),
      role: 'host',
      reconnected: true,
    };
  }

  getRoomSnapshot(rawRoomId: string, now = Date.now()): RoomStateSnapshot | null {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return null;
    return this.toSnapshot(room, now);
  }

  getParticipantBySocket(rawRoomId: string, socketId: string): Participant | null {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return null;
    return room.participants.find((p) => p.socketId === socketId) ?? null;
  }

  getPeerSockets(rawRoomId: string, excludeSocketId: string): Participant[] {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return [];
    return room.participants.filter((p) => p.socketId !== excludeSocketId && p.connected);
  }

  setMedia(
    rawRoomId: string,
    socketId: string,
    media: Omit<MediaSourceState, 'updatedBy' | 'updatedAt'>,
    now = Date.now(),
  ): { media: MediaSourceState; playback: PlaybackState; systemMessage: ChatMessage } | null {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return null;
    const sender = room.participants.find((p) => p.socketId === socketId);
    if (!sender) return null;

    const nextMedia: MediaSourceState = {
      ...media,
      updatedBy: sender.displayName,
      updatedAt: now,
    };

    room.media = nextMedia;
    room.playback = {
      isPlaying: false,
      currentTime: 0,
      playbackRate: 1,
      updatedAt: now,
    };

    const label =
      media.title ||
      media.fileName ||
      (media.sourceType === 'gdrive' ? 'Google Drive video' : 'video stream');

    const systemMessage: ChatMessage = {
      id: crypto.randomUUID(),
      senderName: 'SyncStream',
      senderRole: 'system',
      text: `${sender.displayName} loaded ${label}.`,
      timestamp: now,
    };
    this.appendMessage(room, systemMessage);

    return {
      media: { ...nextMedia },
      playback: { ...room.playback },
      systemMessage,
    };
  }

  updatePlayback(
    rawRoomId: string,
    socketId: string,
    patch: Partial<Pick<PlaybackState, 'isPlaying' | 'currentTime' | 'playbackRate'>>,
    now = Date.now(),
  ): { playback: PlaybackState; sender: Participant } | null {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return null;
    const sender = room.participants.find((p) => p.socketId === socketId);
    if (!sender) return null;

    const liveTime = computeLiveTime(room.playback, now);
    room.playback = {
      isPlaying: patch.isPlaying ?? room.playback.isPlaying,
      currentTime:
        typeof patch.currentTime === 'number' && Number.isFinite(patch.currentTime)
          ? Math.max(0, patch.currentTime)
          : liveTime,
      playbackRate:
        typeof patch.playbackRate === 'number' && Number.isFinite(patch.playbackRate)
          ? Math.min(4, Math.max(0.25, patch.playbackRate))
          : room.playback.playbackRate,
      updatedAt: now,
    };

    return {
      playback: { ...room.playback },
      sender: { ...sender },
    };
  }

  addChatMessage(rawRoomId: string, socketId: string, text: string, now = Date.now()): ChatMessage | null {
    const room = this.rooms.get(normalizeRoomId(rawRoomId));
    if (!room) return null;
    const sender = room.participants.find((p) => p.socketId === socketId);
    if (!sender) return null;

    const cleanText = text.trim().slice(0, 1000);
    if (!cleanText) return null;

    const msg: ChatMessage = {
      id: crypto.randomUUID(),
      senderClientId: sender.clientId,
      senderName: sender.displayName,
      senderRole: sender.role,
      text: cleanText,
      timestamp: now,
    };
    this.appendMessage(room, msg);
    return msg;
  }

  leaveRoom(rawRoomId: string, socketId: string, now = Date.now()): {
    roomId: string;
    leftParticipant: Participant;
    roomState: RoomStateSnapshot | null;
  } | null {
    const roomId = normalizeRoomId(rawRoomId);
    const room = this.rooms.get(roomId);
    if (!room) return null;

    const idx = room.participants.findIndex((p) => p.socketId === socketId);
    if (idx === -1) return null;

    const [leftParticipant] = room.participants.splice(idx, 1);
    if (room.participants.length > 0 && !room.participants.some((p) => p.role === 'host')) {
      room.participants[0].role = 'host';
    }

    if (room.participants.length === 0) {
      room.emptySince = now;
      return { roomId, leftParticipant, roomState: null };
    }

    this.appendMessage(room, {
      id: crypto.randomUUID(),
      senderName: 'SyncStream',
      senderRole: 'system',
      text: `${leftParticipant.displayName} left the Watch Party.`,
      timestamp: now,
    });

    return {
      roomId,
      leftParticipant,
      roomState: this.toSnapshot(room, now),
    };
  }

  markDisconnected(socketId: string, now = Date.now()): Array<{
    roomId: string;
    participant: Participant;
    roomState: RoomStateSnapshot;
  }> {
    const affected: Array<{
      roomId: string;
      participant: Participant;
      roomState: RoomStateSnapshot;
    }> = [];

    for (const room of this.rooms.values()) {
      const participant = room.participants.find((p) => p.socketId === socketId);
      if (!participant) continue;

      participant.connected = false;
      participant.disconnectedAt = now;

      const anyConnected = room.participants.some((p) => p.connected);
      if (!anyConnected) {
        room.emptySince = now;
        // Pause playback when everyone disconnects
        room.playback = {
          ...room.playback,
          currentTime: computeLiveTime(room.playback, now),
          isPlaying: false,
          updatedAt: now,
        };
      }

      affected.push({
        roomId: room.roomId,
        participant: { ...participant },
        roomState: this.toSnapshot(room, now),
      });
    }

    return affected;
  }

  cleanupExpiredRooms(now = Date.now()): number {
    let removed = 0;
    for (const [roomId, room] of this.rooms.entries()) {
      this.pruneExpiredParticipants(room, now);
      if (room.participants.length === 0) {
        const emptySince = room.emptySince ?? now;
        if (now - emptySince >= EMPTY_ROOM_TTL_MS) {
          this.rooms.delete(roomId);
          removed++;
        }
      }
    }
    return removed;
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  private appendMessage(room: InternalRoom, message: ChatMessage): void {
    room.messages.push(message);
    if (room.messages.length > MAX_CHAT_MESSAGES) {
      room.messages.splice(0, room.messages.length - MAX_CHAT_MESSAGES);
    }
  }
}
