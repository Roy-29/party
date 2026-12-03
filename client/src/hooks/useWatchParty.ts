import { useCallback, useEffect, useRef, useState } from 'react';
import type { Socket } from 'socket.io-client';
import type {
  ChatMessage,
  FloatingReaction,
  MediaSourceState,
  Participant,
  ParticipantRole,
  PlaybackState,
  RoomActionAck,
  RoomStateSnapshot,
  StatusToast,
} from '../types/watchParty';
import { formatTimestamp } from '../utils/timeFormat';
import { getOrCreateClientId } from './useSocket';

export interface RemoteSyncCommand {
  id: string;
  type: 'play' | 'pause' | 'seek' | 'rate' | 'sync';
  isPlaying?: boolean;
  currentTime: number;
  playbackRate?: number;
  actorName: string;
}

export function useWatchParty(socket: Socket | null) {
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const [roomId, setRoomId] = useState<string | null>(null);
  const [role, setRole] = useState<ParticipantRole>('host');
  const [displayName, setDisplayName] = useState<string>('');
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [media, setMedia] = useState<MediaSourceState | null>(null);
  const [playback, setPlayback] = useState<PlaybackState>({
    isPlaying: false,
    currentTime: 0,
    playbackRate: 1,
    updatedAt: Date.now(),
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [toasts, setToasts] = useState<StatusToast[]>([]);
  const [floatingReactions, setFloatingReactions] = useState<FloatingReaction[]>([]);
  const [remoteCommand, setRemoteCommand] = useState<RemoteSyncCommand | null>(null);
  const [localObjectUrl, setLocalObjectUrl] = useState<string | null>(null);
  const [localFileName, setLocalFileName] = useState<string | null>(null);

  // Ref for reading live video element state when responding to peer sync-requests
  const playbackSnapshotGetterRef = useRef<(() => { isPlaying: boolean; currentTime: number; playbackRate: number }) | null>(null);
  const sessionCredentialsRef = useRef<{ roomId: string; displayName: string } | null>(null);
  const localObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    localObjectUrlRef.current = localObjectUrl;
  }, [localObjectUrl]);

  useEffect(() => {
    return () => {
      if (localObjectUrlRef.current) {
        URL.revokeObjectURL(localObjectUrlRef.current);
      }
    };
  }, []);

  const pushToast = useCallback((message: string, tone: StatusToast['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone, createdAt: Date.now() }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const applyRoomSnapshot = useCallback((snapshot: RoomStateSnapshot, assignedRole: ParticipantRole, name: string) => {
    setRoomId(snapshot.roomId);
    setRole(assignedRole);
    setDisplayName(name);
    setParticipants(snapshot.participants);
    setMedia(snapshot.media);
    setPlayback(snapshot.playback);
    setMessages(snapshot.messages);
    sessionCredentialsRef.current = { roomId: snapshot.roomId, displayName: name };
  }, []);

  const createRoom = useCallback(
    (name: string): Promise<RoomActionAck> => {
      return new Promise((resolve) => {
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'Not connected to the Watch Party server yet.' });
          return;
        }
        socket.emit(
          'create-room',
          { displayName: name, clientId: clientIdRef.current },
          (res: RoomActionAck) => {
            if (res.ok && res.roomState && res.role) {
              applyRoomSnapshot(res.roomState, res.role, name.trim());
              pushToast(`Room ${res.roomState.roomId} created`, 'info');
            }
            resolve(res);
          },
        );
      });
    },
    [socket, applyRoomSnapshot, pushToast],
  );

  const joinRoom = useCallback(
    (code: string, name: string): Promise<RoomActionAck> => {
      return new Promise((resolve) => {
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'Not connected to the Watch Party server yet.' });
          return;
        }
        socket.emit(
          'join-room',
          { roomId: code, displayName: name, clientId: clientIdRef.current },
          (res: RoomActionAck) => {
            if (res.ok && res.roomState && res.role) {
              applyRoomSnapshot(res.roomState, res.role, name.trim());
              if (res.roomState.media) {
                setRemoteCommand({
                  id: `${Date.now()}-join-sync`,
                  type: 'sync',
                  isPlaying: res.roomState.playback.isPlaying,
                  currentTime: res.roomState.playback.currentTime,
                  playbackRate: res.roomState.playback.playbackRate,
                  actorName: 'Room',
                });
                pushToast(
                  `Synced to ${formatTimestamp(res.roomState.playback.currentTime)}`,
                  'sync',
                );
              } else {
                pushToast(`Joined room ${res.roomState.roomId}`, 'info');
              }
            }
            resolve(res);
          },
        );
      });
    },
    [socket, applyRoomSnapshot, pushToast],
  );

  const leaveRoom = useCallback(() => {
    if (socket && roomId) {
      socket.emit('leave-room', { roomId });
    }
    if (localObjectUrl) {
      URL.revokeObjectURL(localObjectUrl);
    }
    sessionCredentialsRef.current = null;
    setRoomId(null);
    setParticipants([]);
    setMedia(null);
    setMessages([]);
    setLocalObjectUrl(null);
    setLocalFileName(null);
    setRemoteCommand(null);
  }, [socket, roomId, localObjectUrl]);

  const setLocalVideoFile = useCallback(
    (file: File, shareWithRoom = true) => {
      if (localObjectUrl) {
        URL.revokeObjectURL(localObjectUrl);
      }
      const nextUrl = URL.createObjectURL(file);
      setLocalObjectUrl(nextUrl);
      setLocalFileName(file.name);

      if (shareWithRoom && socket && roomId) {
        socket.emit('set-media', {
          roomId,
          media: {
            sourceType: 'local',
            playbackMode: 'video',
            fileName: file.name,
            fileSize: file.size,
            title: file.name,
          },
        });
      }
    },
    [localObjectUrl, socket, roomId],
  );

  const setRemoteMedia = useCallback(
    (nextMedia: Omit<MediaSourceState, 'updatedBy' | 'updatedAt'>) => {
      if (!socket || !roomId) return;
      socket.emit('set-media', { roomId, media: nextMedia });
    },
    [socket, roomId],
  );

  const emitPlay = useCallback(
    (currentTime: number, playbackRate: number) => {
      setPlayback((prev) => ({
        ...prev,
        isPlaying: true,
        currentTime,
        playbackRate,
        updatedAt: Date.now(),
      }));
      if (!socket || !roomId) return;
      socket.emit('play', { roomId, currentTime, playbackRate });
    },
    [socket, roomId],
  );

  const emitPause = useCallback(
    (currentTime: number) => {
      setPlayback((prev) => ({
        ...prev,
        isPlaying: false,
        currentTime,
        updatedAt: Date.now(),
      }));
      if (!socket || !roomId) return;
      socket.emit('pause', { roomId, currentTime });
    },
    [socket, roomId],
  );

  const emitSeek = useCallback(
    (currentTime: number) => {
      setPlayback((prev) => ({
        ...prev,
        currentTime,
        updatedAt: Date.now(),
      }));
      if (!socket || !roomId) return;
      socket.emit('seek', { roomId, currentTime });
    },
    [socket, roomId],
  );

  const emitRateChange = useCallback(
    (playbackRate: number, currentTime: number) => {
      setPlayback((prev) => ({
        ...prev,
        playbackRate,
        currentTime,
        updatedAt: Date.now(),
      }));
      if (!socket || !roomId) return;
      socket.emit('rate-change', { roomId, playbackRate, currentTime });
    },
    [socket, roomId],
  );

  const requestSync = useCallback(() => {
    if (!socket || !roomId) return;
    socket.emit('sync-request', { roomId });
    pushToast('Requesting live timestamp from friend...', 'info');
  }, [socket, roomId, pushToast]);

  const sendChatMessage = useCallback(
    (text: string) => {
      if (!socket || !roomId || !text.trim()) return;
      socket.emit('chat-message', { roomId, text });
    },
    [socket, roomId],
  );

  const sendReaction = useCallback(
    (emoji: string) => {
      if (!socket || !roomId) return;
      socket.emit('reaction', { roomId, emoji });
    },
    [socket, roomId],
  );

  // Re-join room automatically on Socket.io reconnect
  useEffect(() => {
    if (!socket) return;

    const handleConnect = () => {
      const creds = sessionCredentialsRef.current;
      if (!creds) return;
      socket.emit(
        'join-room',
        { roomId: creds.roomId, displayName: creds.displayName, clientId: clientIdRef.current },
        (res: RoomActionAck) => {
          if (res.ok && res.roomState && res.role) {
            applyRoomSnapshot(res.roomState, res.role, creds.displayName);
            pushToast('Reconnected to Watch Party', 'sync');
          }
        },
      );
    };

    socket.on('connect', handleConnect);
    return () => {
      socket.off('connect', handleConnect);
    };
  }, [socket, applyRoomSnapshot, pushToast]);

  // Listen for all Watch Party Socket.io events
  useEffect(() => {
    if (!socket) return;

    const onRoomPresence = (payload: {
      participants: Participant[];
      event: 'joined' | 'reconnected' | 'left' | 'disconnected';
      actorName: string;
      systemMessage: ChatMessage | null;
    }) => {
      setParticipants(payload.participants);
      const mine = payload.participants.find((p) => p.clientId === clientIdRef.current);
      if (mine) {
        setRole(mine.role);
      }
      if (payload.systemMessage) {
        setMessages((prev) => [...prev, payload.systemMessage!]);
      }
      if (payload.event === 'joined') {
        pushToast(`${payload.actorName} joined the Watch Party`, 'info');
      } else if (payload.event === 'reconnected') {
        pushToast(`${payload.actorName} reconnected`, 'info');
      } else if (payload.event === 'disconnected') {
        pushToast(`${payload.actorName} connection dropped — waiting for reconnect`, 'warning');
      } else if (payload.event === 'left') {
        pushToast(`${payload.actorName} left the room`, 'warning');
      }
    };

    const onMediaUpdated = (payload: {
      media: MediaSourceState;
      playback: PlaybackState;
      systemMessage: ChatMessage;
    }) => {
      setMedia(payload.media);
      setPlayback(payload.playback);
      setMessages((prev) => [...prev, payload.systemMessage]);
      setRemoteCommand({
        id: `${Date.now()}-media`,
        type: 'sync',
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
        actorName: payload.media.updatedBy,
      });
      pushToast(`${payload.media.updatedBy} loaded a new video`, 'info');
    };

    const onRemotePlay = (payload: { currentTime: number; playbackRate: number; actorName: string }) => {
      setPlayback((prev) => ({
        ...prev,
        isPlaying: true,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        updatedAt: Date.now(),
      }));
      setRemoteCommand({
        id: `${Date.now()}-play`,
        type: 'play',
        isPlaying: true,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        actorName: payload.actorName,
      });
      pushToast(`${payload.actorName} played at ${formatTimestamp(payload.currentTime)}`, 'sync');
    };

    const onRemotePause = (payload: { currentTime: number; actorName: string }) => {
      setPlayback((prev) => ({
        ...prev,
        isPlaying: false,
        currentTime: payload.currentTime,
        updatedAt: Date.now(),
      }));
      setRemoteCommand({
        id: `${Date.now()}-pause`,
        type: 'pause',
        isPlaying: false,
        currentTime: payload.currentTime,
        actorName: payload.actorName,
      });
      pushToast(`${payload.actorName} paused at ${formatTimestamp(payload.currentTime)}`, 'sync');
    };

    const onRemoteSeek = (payload: { currentTime: number; actorName: string }) => {
      setPlayback((prev) => ({
        ...prev,
        currentTime: payload.currentTime,
        updatedAt: Date.now(),
      }));
      setRemoteCommand({
        id: `${Date.now()}-seek`,
        type: 'seek',
        currentTime: payload.currentTime,
        actorName: payload.actorName,
      });
      pushToast(`${payload.actorName} jumped to ${formatTimestamp(payload.currentTime)}`, 'sync');
    };

    const onRemoteRateChange = (payload: {
      currentTime: number;
      playbackRate: number;
      actorName: string;
    }) => {
      setPlayback((prev) => ({
        ...prev,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        updatedAt: Date.now(),
      }));
      setRemoteCommand({
        id: `${Date.now()}-rate`,
        type: 'rate',
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        actorName: payload.actorName,
      });
      pushToast(`${payload.actorName} set speed to ${payload.playbackRate}x`, 'sync');
    };

    const onRequestHostSync = (payload: { targetSocketId: string; requesterName: string }) => {
      const currentRoom = sessionCredentialsRef.current?.roomId;
      if (!currentRoom) return;
      const snap = playbackSnapshotGetterRef.current?.() ?? {
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
      };
      socket.emit('sync-report', {
        roomId: currentRoom,
        isPlaying: snap.isPlaying,
        currentTime: snap.currentTime,
        playbackRate: snap.playbackRate,
        targetSocketId: payload.targetSocketId,
      });
    };

    const onSyncState = (payload: {
      isPlaying: boolean;
      currentTime: number;
      playbackRate: number;
      fromName: string;
    }) => {
      setPlayback({
        isPlaying: payload.isPlaying,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        updatedAt: Date.now(),
      });
      setRemoteCommand({
        id: `${Date.now()}-sync`,
        type: 'sync',
        isPlaying: payload.isPlaying,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        actorName: payload.fromName,
      });
      pushToast(`Synced to ${formatTimestamp(payload.currentTime)}`, 'sync');
    };

    const onChatMessage = (msg: ChatMessage) => {
      setMessages((prev) => [...prev, msg]);
    };

    const onReaction = (payload: { id: string; emoji: string; senderName: string }) => {
      const reaction: FloatingReaction = {
        id: payload.id,
        emoji: payload.emoji,
        senderName: payload.senderName,
        xPercent: 18 + Math.random() * 64,
        driftX: (Math.random() - 0.5) * 44,
      };
      setFloatingReactions((prev) => [...prev.slice(-18), reaction]);
      window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((r) => r.id !== reaction.id));
      }, 2700);
    };

    socket.on('room-presence', onRoomPresence);
    socket.on('media-updated', onMediaUpdated);
    socket.on('remote-play', onRemotePlay);
    socket.on('remote-pause', onRemotePause);
    socket.on('remote-seek', onRemoteSeek);
    socket.on('remote-rate-change', onRemoteRateChange);
    socket.on('request-host-sync', onRequestHostSync);
    socket.on('sync-state', onSyncState);
    socket.on('chat-message', onChatMessage);
    socket.on('reaction', onReaction);

    return () => {
      socket.off('room-presence', onRoomPresence);
      socket.off('media-updated', onMediaUpdated);
      socket.off('remote-play', onRemotePlay);
      socket.off('remote-pause', onRemotePause);
      socket.off('remote-seek', onRemoteSeek);
      socket.off('remote-rate-change', onRemoteRateChange);
      socket.off('request-host-sync', onRequestHostSync);
      socket.off('sync-state', onSyncState);
      socket.off('chat-message', onChatMessage);
      socket.off('reaction', onReaction);
    };
  }, [socket, pushToast]);

  return {
    clientId: clientIdRef.current,
    roomId,
    role,
    displayName,
    participants,
    media,
    playback,
    messages,
    toasts,
    floatingReactions,
    remoteCommand,
    localObjectUrl,
    localFileName,
    playbackSnapshotGetterRef,
    pushToast,
    createRoom,
    joinRoom,
    leaveRoom,
    setLocalVideoFile,
    setRemoteMedia,
    emitPlay,
    emitPause,
    emitSeek,
    emitRateChange,
    requestSync,
    sendChatMessage,
    sendReaction,
  };
}
