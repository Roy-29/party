import crypto from 'node:crypto';
import type { Server } from 'socket.io';
import { RoomStore, normalizeRoomId } from './roomStore.js';
import type {
  ChatMessagePayload,
  CreateRoomPayload,
  JoinRoomPayload,
  PlaybackEventPayload,
  ReactionPayload,
  RestoreRoomPayload,
  RoomActionAck,
  SetMediaPayload,
  SyncReportPayload,
} from './types.js';

const ALLOWED_REACTIONS = new Set(['😂', '😱', '🔥', '❤️', '👏']);

export function registerWatchPartySocket(io: Server, store: RoomStore): void {
  io.on('connection', (socket) => {
    socket.on('create-room', (payload: CreateRoomPayload, ack?: (res: RoomActionAck) => void) => {
      const displayName = payload?.displayName?.trim();
      const clientId = payload?.clientId?.trim() || socket.id;

      if (!displayName) {
        ack?.({ ok: false, error: 'Please enter a display name.' });
        return;
      }

      const { roomState, role } = store.createRoom(displayName, clientId, socket.id);
      socket.join(roomState.roomId);
      ack?.({
        ok: true,
        roomId: roomState.roomId,
        role,
        roomState,
      });
    });

    socket.on('join-room', (payload: JoinRoomPayload, ack?: (res: RoomActionAck) => void) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      const displayName = payload?.displayName?.trim();
      const clientId = payload?.clientId?.trim() || socket.id;

      if (!displayName) {
        ack?.({ ok: false, error: 'Please enter your display name.' });
        return;
      }

      const result = store.joinRoom(roomId, displayName, clientId, socket.id);
      if ('error' in result) {
        ack?.({ ok: false, error: result.error });
        return;
      }

      socket.join(result.roomState.roomId);
      ack?.({
        ok: true,
        roomId: result.roomState.roomId,
        role: result.role,
        roomState: result.roomState,
      });

      socket.to(result.roomState.roomId).emit('room-presence', {
        participants: result.roomState.participants,
        event: result.reconnected ? 'reconnected' : 'joined',
        actorName: displayName,
        systemMessage: result.reconnected
          ? null
          : result.roomState.messages[result.roomState.messages.length - 1],
      });

      const peers = store.getPeerSockets(result.roomState.roomId, socket.id);
      const hostOrPeer = peers.find((p) => p.role === 'host') ?? peers[0];
      if (hostOrPeer) {
        io.to(hostOrPeer.socketId).emit('request-host-sync', {
          targetSocketId: socket.id,
          requesterName: displayName,
        });
      }
    });

    socket.on('restore-room', (payload: RestoreRoomPayload, ack?: (res: RoomActionAck) => void) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      const displayName = payload?.displayName?.trim();
      const clientId = payload?.clientId?.trim() || socket.id;

      if (!displayName) {
        ack?.({ ok: false, error: 'Display name is required.' });
        return;
      }

      const result = store.restoreRoom(
        roomId,
        displayName,
        clientId,
        socket.id,
        { media: payload?.media ?? null, playback: payload?.playback ?? null },
      );

      if ('error' in result) {
        ack?.({ ok: false, error: result.error });
        return;
      }

      socket.join(result.roomState.roomId);
      ack?.({
        ok: true,
        roomId: result.roomState.roomId,
        role: result.role,
        roomState: result.roomState,
      });

      const peers = store.getPeerSockets(result.roomState.roomId, socket.id);
      const hostOrPeer = peers.find((p) => p.role === 'host') ?? peers[0];
      if (hostOrPeer) {
        io.to(hostOrPeer.socketId).emit('request-host-sync', {
          targetSocketId: socket.id,
          requesterName: displayName,
        });
      }
    });

    socket.on('set-media', (payload: SetMediaPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId || !payload?.media) return;

      const updated = store.setMedia(roomId, socket.id, payload.media);
      if (!updated) return;

      io.to(roomId).emit('media-updated', {
        media: updated.media,
        playback: updated.playback,
        systemMessage: updated.systemMessage,
      });
    });

    socket.on('play', (payload: PlaybackEventPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const updated = store.updatePlayback(roomId, socket.id, {
        isPlaying: true,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
      });
      if (!updated) return;

      socket.to(roomId).emit('remote-play', {
        currentTime: updated.playback.currentTime,
        playbackRate: updated.playback.playbackRate,
        actorName: updated.sender.displayName,
      });
    });

    socket.on('pause', (payload: PlaybackEventPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const updated = store.updatePlayback(roomId, socket.id, {
        isPlaying: false,
        currentTime: payload.currentTime,
      });
      if (!updated) return;

      socket.to(roomId).emit('remote-pause', {
        currentTime: updated.playback.currentTime,
        actorName: updated.sender.displayName,
      });
    });

    socket.on('seek', (payload: PlaybackEventPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const updated = store.updatePlayback(roomId, socket.id, {
        currentTime: payload.currentTime,
      });
      if (!updated) return;

      socket.to(roomId).emit('remote-seek', {
        currentTime: updated.playback.currentTime,
        actorName: updated.sender.displayName,
      });
    });

    socket.on('rate-change', (payload: PlaybackEventPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const updated = store.updatePlayback(roomId, socket.id, {
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
      });
      if (!updated) return;

      socket.to(roomId).emit('remote-rate-change', {
        currentTime: updated.playback.currentTime,
        playbackRate: updated.playback.playbackRate,
        actorName: updated.sender.displayName,
      });
    });

    socket.on('sync-request', (payload: { roomId: string }) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const requester = store.getParticipantBySocket(roomId, socket.id);
      if (!requester) return;

      const peers = store.getPeerSockets(roomId, socket.id);
      const hostOrPeer = peers.find((p) => p.role === 'host') ?? peers[0];

      if (hostOrPeer) {
        io.to(hostOrPeer.socketId).emit('request-host-sync', {
          targetSocketId: socket.id,
          requesterName: requester.displayName,
        });
      } else {
        const snapshot = store.getRoomSnapshot(roomId);
        if (snapshot) {
          socket.emit('sync-state', {
            isPlaying: snapshot.playback.isPlaying,
            currentTime: snapshot.playback.currentTime,
            playbackRate: snapshot.playback.playbackRate,
            fromName: 'Room State',
          });
        }
      }
    });

    socket.on('sync-report', (payload: SyncReportPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      const updated = store.updatePlayback(roomId, socket.id, {
        isPlaying: payload.isPlaying,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
      });
      if (!updated) return;

      const syncPayload = {
        isPlaying: updated.playback.isPlaying,
        currentTime: updated.playback.currentTime,
        playbackRate: updated.playback.playbackRate,
        fromName: updated.sender.displayName,
        isHeartbeat: Boolean(payload.isHeartbeat),
      };

      if (payload.targetSocketId) {
        io.to(payload.targetSocketId).emit('sync-state', syncPayload);
      } else {
        socket.to(roomId).emit('sync-state', syncPayload);
      }
    });

    socket.on('chat-message', (payload: ChatMessagePayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId || !payload?.text) return;

      const msg = store.addChatMessage(roomId, socket.id, payload.text);
      if (!msg) return;

      io.to(roomId).emit('chat-message', msg);
    });

    socket.on('reaction', (payload: ReactionPayload) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId || !ALLOWED_REACTIONS.has(payload?.emoji)) return;

      const sender = store.getParticipantBySocket(roomId, socket.id);
      if (!sender) return;

      io.to(roomId).emit('reaction', {
        id: crypto.randomUUID(),
        emoji: payload.emoji,
        senderName: sender.displayName,
        senderRole: sender.role,
        timestamp: Date.now(),
      });
    });

    socket.on('leave-room', (payload: { roomId: string }) => {
      const roomId = normalizeRoomId(payload?.roomId || '');
      if (!roomId) return;

      socket.leave(roomId);
      const result = store.leaveRoom(roomId, socket.id);
      if (!result || !result.roomState) return;

      io.to(roomId).emit('room-presence', {
        participants: result.roomState.participants,
        event: 'left',
        actorName: result.leftParticipant.displayName,
        systemMessage: result.roomState.messages[result.roomState.messages.length - 1],
      });
    });

    socket.on('disconnect', () => {
      const affected = store.markDisconnected(socket.id);
      for (const item of affected) {
        socket.to(item.roomId).emit('room-presence', {
          participants: item.roomState.participants,
          event: 'disconnected',
          actorName: item.participant.displayName,
          systemMessage: null,
        });
      }
    });
  });
}
