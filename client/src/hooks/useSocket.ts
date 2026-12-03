import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { ConnectionStatus } from '../types/watchParty';

interface SocketConnectionConfig {
  url: string;
  path?: string;
  transports: Array<'websocket' | 'polling'>;
}

function resolveSocketConfig(): SocketConnectionConfig {
  const explicitUrl = import.meta.env.VITE_SOCKET_URL?.trim();
  if (explicitUrl) {
    return {
      url: explicitUrl,
      transports: ['websocket', 'polling'],
    };
  }

  if (typeof window !== 'undefined') {
    const isLocalHost =
      window.location.hostname === 'localhost' ||
      window.location.hostname === '127.0.0.1' ||
      window.location.port === '5173';

    if (isLocalHost) {
      return {
        url: `${window.location.protocol}//${window.location.hostname}:4000`,
        transports: ['websocket', 'polling'],
      };
    }

    // Deployed on Vercel: connect to Vercel Function Socket.IO endpoint
    return {
      url: window.location.origin,
      path: '/api/socket-io/socket.io',
      transports: ['websocket'],
    };
  }

  return {
    url: 'http://localhost:4000',
    transports: ['websocket', 'polling'],
  };
}

const SOCKET_CONFIG = resolveSocketConfig();

export function getOrCreateClientId(): string {
  const storageKey = 'syncstream_client_id';
  try {
    const existing = sessionStorage.getItem(storageKey);
    if (existing) return existing;
    const generated =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `client-${Math.random().toString(36).slice(2, 11)}`;
    sessionStorage.setItem(storageKey, generated);
    return generated;
  } catch {
    return `client-${Math.random().toString(36).slice(2, 11)}`;
  }
}

export function useSocket() {
  const socketRef = useRef<Socket | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [status, setStatus] = useState<ConnectionStatus>('connecting');
  const [connectionError, setConnectionError] = useState<string | null>(null);

  useEffect(() => {
    const instance = io(SOCKET_CONFIG.url, {
      ...(SOCKET_CONFIG.path ? { path: SOCKET_CONFIG.path } : {}),
      transports: SOCKET_CONFIG.transports,
      reconnectionAttempts: Infinity,
      reconnectionDelay: 400,
      reconnectionDelayMax: 4000,
      timeout: 10000,
    });

    socketRef.current = instance;
    setSocket(instance);

    const onConnect = () => {
      setStatus('connected');
      setConnectionError(null);
    };

    const onDisconnect = (reason: string) => {
      setStatus(reason === 'io client disconnect' ? 'disconnected' : 'connecting');
    };

    const onConnectError = (err: Error) => {
      setStatus('error');
      setConnectionError(
        `Unable to reach SyncStream server (${SOCKET_CONFIG.url}): ${err.message || 'Connection failed'}`,
      );
    };

    const onReconnectAttempt = () => {
      setStatus('connecting');
    };

    instance.on('connect', onConnect);
    instance.on('disconnect', onDisconnect);
    instance.on('connect_error', onConnectError);
    instance.io.on('reconnect_attempt', onReconnectAttempt);

    return () => {
      instance.off('connect', onConnect);
      instance.off('disconnect', onDisconnect);
      instance.off('connect_error', onConnectError);
      instance.io.off('reconnect_attempt', onReconnectAttempt);
      instance.disconnect();
      socketRef.current = null;
      setSocket(null);
    };
  }, []);

  const reconnectNow = () => {
    if (socketRef.current && !socketRef.current.connected) {
      setStatus('connecting');
      socketRef.current.connect();
    }
  };

  return {
    socket,
    status,
    connectionError,
    socketUrl: SOCKET_CONFIG.url,
    reconnectNow,
  };
}
