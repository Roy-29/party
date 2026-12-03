import { AlertCircle, ArrowRight, Clapperboard, PlusCircle, RefreshCw, Sparkles, Wifi, WifiOff } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import type { ConnectionStatus, RoomActionAck } from '../types/watchParty';

interface LobbyScreenProps {
  initialRoomCode: string;
  initialError?: string | null;
  connectionStatus: ConnectionStatus;
  connectionError: string | null;
  onReconnect: () => void;
  onCreateRoom: (displayName: string) => Promise<RoomActionAck>;
  onJoinRoom: (roomCode: string, displayName: string) => Promise<RoomActionAck>;
}

export function LobbyScreen({
  initialRoomCode,
  initialError = null,
  connectionStatus,
  connectionError,
  onReconnect,
  onCreateRoom,
  onJoinRoom,
}: LobbyScreenProps) {
  const [mode, setMode] = useState<'create' | 'join'>(initialRoomCode ? 'join' : 'create');
  const [displayName, setDisplayName] = useState(() => {
    try {
      return localStorage.getItem('syncstream_display_name') || '';
    } catch {
      return '';
    }
  });
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(initialError);

  const persistName = (name: string) => {
    try {
      localStorage.setItem('syncstream_display_name', name.trim());
    } catch {
      // ignore storage errors
    }
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Enter your display name first.');
      return;
    }
    setError(null);
    setSubmitting(true);
    persistName(displayName);
    const res = await onCreateRoom(displayName);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Could not create room.');
    }
  };

  const handleJoin = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError('Enter your display name first.');
      return;
    }
    if (!roomCode.trim()) {
      setError('Enter the 6-character room code from your friend.');
      return;
    }
    setError(null);
    setSubmitting(true);
    persistName(displayName);
    const res = await onJoinRoom(roomCode, displayName);
    setSubmitting(false);
    if (!res.ok) {
      setError(res.error || 'Could not join room.');
    }
  };

  const isConnected = connectionStatus === 'connected';

  return (
    <div className="relative flex min-h-dvh flex-col items-center justify-center overflow-hidden bg-zinc-950 px-4 py-8 text-zinc-100">
      {/* Subtle Cinema Ambient Glow */}
      <div className="pointer-events-none absolute top-0 left-1/2 h-105 w-180 -translate-x-1/2 rounded-full bg-amber-500/10 blur-[120px]" />

      <div className="relative z-10 w-full max-w-md">
        {/* Header */}
        <div className="mb-7 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/15 text-amber-400 shadow-lg shadow-amber-500/10">
            <Clapperboard className="h-7 w-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
            SyncStream <span className="text-amber-400">Drive</span>
          </h1>
          <p className="mt-2 text-sm text-zinc-400">
            Private two-person Watch Party for Google Drive movies, streams, and local files.
          </p>
        </div>

        {/* Connection Pill */}
        <div className="mb-4 flex items-center justify-center">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${
              isConnected
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
                : connectionStatus === 'connecting'
                  ? 'border-amber-500/25 bg-amber-500/10 text-amber-300'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
            }`}
          >
            {isConnected ? (
              <Wifi className="h-3.5 w-3.5" />
            ) : (
              <WifiOff className="h-3.5 w-3.5" />
            )}
            <span>
              {isConnected
                ? 'Sync Server Connected'
                : connectionStatus === 'connecting'
                  ? 'Connecting to Sync Server...'
                  : 'Sync Server Disconnected'}
            </span>
            {!isConnected && (
              <button
                type="button"
                onClick={onReconnect}
                className="ml-1 inline-flex items-center gap-1 rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white hover:bg-white/20"
              >
                <RefreshCw className="h-3 w-3" />
                Retry
              </button>
            )}
          </div>
        </div>

        {connectionError && !isConnected && (
          <div className="mb-4 flex items-start gap-2 rounded-2xl border border-rose-500/25 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
            <span>{connectionError}</span>
          </div>
        )}

        {/* Main Card */}
        <div className="rounded-3xl border border-white/10 bg-zinc-900/80 p-5 shadow-2xl backdrop-blur-xl sm:p-6">
          {/* Mode Switcher */}
          <div className="mb-5 grid grid-cols-2 gap-1.5 rounded-2xl bg-zinc-950/80 p-1">
            <button
              type="button"
              onClick={() => {
                setMode('create');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
                mode === 'create'
                  ? 'bg-amber-500 text-zinc-950 shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <PlusCircle className="h-4 w-4" />
              <span>Create Party</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('join');
                setError(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-xl py-2.5 text-xs font-semibold transition sm:text-sm ${
                mode === 'join'
                  ? 'bg-amber-500 text-zinc-950 shadow'
                  : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <ArrowRight className="h-4 w-4" />
              <span>Join Room</span>
            </button>
          </div>

          <form onSubmit={mode === 'create' ? handleCreate : handleJoin} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                Your Display Name
              </label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => {
                  const val = e.target.value;
                  setDisplayName(val);
                  persistName(val);
                  setError(null);
                }}
                maxLength={32}
                placeholder="e.g., Maya"
                className="w-full rounded-xl border border-white/10 bg-zinc-950/90 px-3.5 py-2.5 text-base text-zinc-100 outline-none focus:ring-2 focus:ring-amber-500/50 sm:text-sm"
              />
            </div>

            {mode === 'join' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-zinc-300">
                  Private Room Code
                </label>
                <input
                  type="text"
                  value={roomCode}
                  onChange={(e) => {
                    setRoomCode(e.target.value.toUpperCase());
                    setError(null);
                  }}
                  maxLength={12}
                  placeholder="e.g., CINE42"
                  className="w-full rounded-xl border border-white/10 bg-zinc-950/90 px-3.5 py-2.5 font-mono text-base tracking-widest text-amber-300 uppercase outline-none focus:ring-2 focus:ring-amber-500/50 sm:text-sm"
                />
              </div>
            )}

            {error && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={!isConnected || submitting}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Sparkles className="h-4 w-4" />
              <span>
                {submitting
                  ? mode === 'create'
                    ? 'Creating Room...'
                    : 'Joining Room...'
                  : mode === 'create'
                    ? 'Create Private Room'
                    : 'Join Watch Party'}
              </span>
            </button>
          </form>

          <p className="mt-4 text-center text-[11px] text-zinc-500">
            Rooms are strictly capped at 2 participants (Host + 1 Guest) with instant mid-session
            timestamp sync.
          </p>
        </div>
      </div>
    </div>
  );
}
