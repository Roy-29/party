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
  type: 'play' | 'pause' | 'seek' | 'rate' | 'sync' | 'heartbeat';
  isPlaying?: boolean;
  currentTime: number;
  playbackRate?: number;
  actorName: string;
}

interface StoredWatchSession {
  roomId: string;
  displayName: string;
  media: MediaSourceState | null;
  playback: PlaybackState;
}

const SESSION_STORAGE_KEY = 'syncstream_active_session';

function readUrlRoomCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    return (params.get('room') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  } catch {
    return '';
  }
}

function loadStoredSession(): StoredWatchSession | null {
  try {
    const raw = sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredWatchSession>;
    if (!parsed?.roomId || !parsed?.displayName) return null;

    const urlRoom = readUrlRoomCode();
    // If the user explicitly opened a different room invite link, don't override it
    if (urlRoom && urlRoom !== parsed.roomId) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
      return null;
    }

    return {
      roomId: parsed.roomId,
      displayName: parsed.displayName,
      media: parsed.media ?? null,
      playback: parsed.playback ?? {
        isPlaying: false,
        currentTime: 0,
        playbackRate: 1,
        updatedAt: Date.now(),
      },
    };
  } catch {
    return null;
  }
}

function saveStoredSession(session: StoredWatchSession | null): void {
  try {
    if (!session) {
      sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage errors
  }
}

export function useWatchParty(socket: Socket | null) {
  const clientIdRef = useRef<string>(getOrCreateClientId());
  const initialStoredRef = useRef<StoredWatchSession | null>(loadStoredSession());

  const [roomId, setRoomId] = useState<string | null>(null);
  const [role, setRole] = useState<ParticipantRole>('host');
  const [displayName, setDisplayName] = useState<string>(
    initialStoredRef.current?.displayName || '',
  );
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
  const [isRestoringSession, setIsRestoringSession] = useState<boolean>(
    Boolean(initialStoredRef.current),
  );
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const playbackSnapshotGetterRef = useRef<
    (() => { isPlaying: boolean; currentTime: number; playbackRate: number }) | null
  >(null);
  const sessionCredentialsRef = useRef<StoredWatchSession | null>(initialStoredRef.current);
  const localObjectUrlRef = useRef<string | null>(null);
  const localFileNameRef = useRef<string | null>(null);
  const roomIdRef = useRef<string | null>(null);

  useEffect(() => {
    localObjectUrlRef.current = localObjectUrl;
  }, [localObjectUrl]);

  useEffect(() => {
    localFileNameRef.current = localFileName;
  }, [localFileName]);

  useEffect(() => {
    roomIdRef.current = roomId;
  }, [roomId]);

  useEffect(() => {
    return () => {
      if (localObjectUrlRef.current) {
        URL.revokeObjectURL(localObjectUrlRef.current);
      }
    };
  }, []);

  // Keep sessionStorage synced with latest room/media/playback so F5 refresh & server recycles recover cleanly
  useEffect(() => {
    if (!roomId || !displayName) return;
    const nextStored: StoredWatchSession = {
      roomId,
      displayName,
      media,
      playback,
    };
    sessionCredentialsRef.current = nextStored;
    saveStoredSession(nextStored);
  }, [roomId, displayName, media, playback]);

  const pushToast = useCallback((message: string, tone: StatusToast['tone'] = 'info') => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, message, tone, createdAt: Date.now() }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3600);
  }, []);

  const applyRoomSnapshot = useCallback(
    (snapshot: RoomStateSnapshot, assignedRole: ParticipantRole, name: string) => {
      setRoomId(snapshot.roomId);
      setRole(assignedRole);
      setDisplayName(name);
      setParticipants(snapshot.participants);
      setMedia(snapshot.media);
      setPlayback(snapshot.playback);
      setMessages(snapshot.messages);
      setIsRestoringSession(false);
      setRestoreError(null);

      const nextSession: StoredWatchSession = {
        roomId: snapshot.roomId,
        displayName: name,
        media: snapshot.media,
        playback: snapshot.playback,
      };
      sessionCredentialsRef.current = nextSession;
      saveStoredSession(nextSession);

      try {
        localStorage.setItem('syncstream_display_name', name);
      } catch {
        // ignore storage errors
      }
    },
    [],
  );

  const createRoom = useCallback(
    (name: string): Promise<RoomActionAck> => {
      return new Promise((resolve) => {
        if (!socket || !socket.connected) {
          resolve({ ok: false, error: 'Not connected to the Watch Party server yet.' });
          return;
        }
        const cleanName = name.trim();
        socket.emit(
          'create-room',
          { displayName: cleanName, clientId: clientIdRef.current },
          (res: RoomActionAck) => {
            if (res.ok && res.roomState && res.role) {
              applyRoomSnapshot(res.roomState, res.role, cleanName);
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
        const cleanName = name.trim();
        socket.emit(
          'join-room',
          { roomId: code, displayName: cleanName, clientId: clientIdRef.current },
          (res: RoomActionAck) => {
            if (res.ok && res.roomState && res.role) {
              applyRoomSnapshot(res.roomState, res.role, cleanName);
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

  const cancelRestore = useCallback(() => {
    sessionCredentialsRef.current = null;
    saveStoredSession(null);
    setIsRestoringSession(false);
    setRestoreError(null);
  }, []);

  const leaveRoom = useCallback(() => {
    if (socket && roomId) {
      socket.emit('leave-room', { roomId });
    }
    if (localObjectUrlRef.current) {
      URL.revokeObjectURL(localObjectUrlRef.current);
    }
    sessionCredentialsRef.current = null;
    saveStoredSession(null);
    setIsRestoringSession(false);
    setRestoreError(null);
    setRoomId(null);
    setParticipants([]);
    setMedia(null);
    setMessages([]);
    setLocalObjectUrl(null);
    setLocalFileName(null);
    setRemoteCommand(null);
  }, [socket, roomId]);

  const setLocalVideoFile = useCallback(
    (file: File, shareWithRoom = true) => {
      if (localObjectUrlRef.current) {
        URL.revokeObjectURL(localObjectUrlRef.current);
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
    [socket, roomId],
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

  // Auto-rejoin or restore room on page refresh or Socket.io reconnect
  useEffect(() => {
    if (!socket) return;

    const rejoinOrRestore = () => {
      const creds = sessionCredentialsRef.current;
      if (!creds) {
        setIsRestoringSession(false);
        return;
      }

      const liveSnapshot = playbackSnapshotGetterRef.current?.();
      const latestPlayback = liveSnapshot
        ? { ...liveSnapshot, updatedAt: Date.now() }
        : creds.playback;

      socket.emit(
        'join-room',
        { roomId: creds.roomId, displayName: creds.displayName, clientId: clientIdRef.current },
        (res: RoomActionAck) => {
          if (res.ok && res.roomState && res.role) {
            applyRoomSnapshot(res.roomState, res.role, creds.displayName);
            if (res.roomState.media) {
              setRemoteCommand({
                id: `${Date.now()}-reconnect-sync`,
                type: 'sync',
                isPlaying: res.roomState.playback.isPlaying,
                currentTime: res.roomState.playback.currentTime,
                playbackRate: res.roomState.playback.playbackRate,
                actorName: 'Room',
              });
            }
            pushToast('Reconnected to Watch Party', 'sync');
            return;
          }

          // If room is genuinely full, return user to lobby with clear error
          const errMsg = res.error || '';
          if (errMsg.toLowerCase().includes('full')) {
            sessionCredentialsRef.current = null;
            saveStoredSession(null);
            setIsRestoringSession(false);
            setRoomId(null);
            setRestoreError(errMsg);
            return;
          }

          // Otherwise server restarted / serverless instance recycled -> restore room seamlessly
          socket.emit(
            'restore-room',
            {
              roomId: creds.roomId,
              displayName: creds.displayName,
              clientId: clientIdRef.current,
              media: creds.media,
              playback: latestPlayback,
            },
            (restoreRes: RoomActionAck) => {
              if (restoreRes.ok && restoreRes.roomState && restoreRes.role) {
                applyRoomSnapshot(restoreRes.roomState, restoreRes.role, creds.displayName);
                if (restoreRes.roomState.media) {
                  setRemoteCommand({
                    id: `${Date.now()}-restore-sync`,
                    type: 'sync',
                    isPlaying: restoreRes.roomState.playback.isPlaying,
                    currentTime: restoreRes.roomState.playback.currentTime,
                    playbackRate: restoreRes.roomState.playback.playbackRate,
                    actorName: 'Session',
                  });
                }
                pushToast('Session restored seamlessly', 'sync');
              } else {
                sessionCredentialsRef.current = null;
                saveStoredSession(null);
                setIsRestoringSession(false);
                setRoomId(null);
                setRestoreError(restoreRes.error || 'Could not rejoin previous room.');
              }
            },
          );
        },
      );
    };

    if (socket.connected && sessionCredentialsRef.current && !roomIdRef.current) {
      rejoinOrRestore();
    }

    socket.on('connect', rejoinOrRestore);
    return () => {
      socket.off('connect', rejoinOrRestore);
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
      // Clear stale local blob URL if media switched away from our currently loaded local file
      if (
        localObjectUrlRef.current &&
        (payload.media.sourceType !== 'local' ||
          payload.media.fileName !== localFileNameRef.current)
      ) {
        URL.revokeObjectURL(localObjectUrlRef.current);
        setLocalObjectUrl(null);
        setLocalFileName(null);
      }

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

    const onRemotePlay = (payload: {
      currentTime: number;
      playbackRate: number;
      actorName: string;
    }) => {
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
      isHeartbeat?: boolean;
    }) => {
      setPlayback({
        isPlaying: payload.isPlaying,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        updatedAt: Date.now(),
      });
      setRemoteCommand({
        id: `${Date.now()}-${payload.isHeartbeat ? 'hb' : 'sync'}`,
        type: payload.isHeartbeat ? 'heartbeat' : 'sync',
        isPlaying: payload.isPlaying,
        currentTime: payload.currentTime,
        playbackRate: payload.playbackRate,
        actorName: payload.fromName,
      });
      if (!payload.isHeartbeat) {
        pushToast(`Synced to ${formatTimestamp(payload.currentTime)}`, 'sync');
      }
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

  // Periodic Host Heartbeat Sync (every 5s while playing <video>) to heal buffering drift automatically
  useEffect(() => {
    const connectedPeers = participants.filter((p) => p.connected).length;
    if (
      !socket ||
      !socket.connected ||
      !roomId ||
      role !== 'host' ||
      connectedPeers < 2 ||
      media?.playbackMode !== 'video' ||
      !playback.isPlaying
    ) {
      return;
    }

    const timer = window.setInterval(() => {
      const snap = playbackSnapshotGetterRef.current?.();
      if (!snap || !snap.isPlaying) return;
      socket.emit('sync-report', {
        roomId,
        isPlaying: snap.isPlaying,
        currentTime: snap.currentTime,
        playbackRate: snap.playbackRate,
        isHeartbeat: true,
      });
    }, 5000);

    return () => window.clearInterval(timer);
  }, [socket, roomId, role, participants, media?.playbackMode, playback.isPlaying]);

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
    isRestoringSession,
    restoreError,
    restoringRoomId: sessionCredentialsRef.current?.roomId || null,
    playbackSnapshotGetterRef,
    pushToast,
    createRoom,
    joinRoom,
    cancelRestore,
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
