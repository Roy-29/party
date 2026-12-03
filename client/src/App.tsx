import { Clapperboard } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { CinemaRoom } from './components/CinemaRoom';
import { LobbyScreen } from './components/LobbyScreen';
import { useSocket } from './hooks/useSocket';
import { useWatchParty } from './hooks/useWatchParty';

export function App() {
  const { socket, status, connectionError, reconnectNow } = useSocket();
  const watchParty = useWatchParty(socket);
  const hadRoomRef = useRef(false);

  const initialRoomCode = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').trim().toUpperCase();
    } catch {
      return '';
    }
  }, []);

  // Keep ?room=CODE in browser URL while inside a room, preserve invite ?room on initial load,
  // and only remove ?room when the user explicitly leaves a room.
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (watchParty.roomId) {
        hadRoomRef.current = true;
        url.searchParams.set('room', watchParty.roomId);
        window.history.replaceState({}, '', url.toString());
      } else if (hadRoomRef.current) {
        hadRoomRef.current = false;
        url.searchParams.delete('room');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
  }, [watchParty.roomId]);

  if (!watchParty.roomId && watchParty.isRestoringSession) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center bg-zinc-950 px-4 text-center text-zinc-100">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/15 text-amber-400">
          <Clapperboard className="h-7 w-7 animate-pulse" />
        </div>
        <h1 className="text-lg font-semibold">
          Rejoining Watch Party{' '}
          {watchParty.restoringRoomId ? (
            <span className="font-mono text-amber-400">{watchParty.restoringRoomId}</span>
          ) : null}
        </h1>
        <p className="mt-1.5 text-xs text-zinc-400">
          Restoring your session, name, and playback timestamp...
        </p>
        <button
          type="button"
          onClick={watchParty.cancelRestore}
          className="mt-5 rounded-xl border border-white/10 bg-zinc-900 px-4 py-2 text-xs font-medium text-zinc-300 transition hover:bg-zinc-800 hover:text-white"
        >
          Cancel &amp; Go to Lobby
        </button>
      </div>
    );
  }

  if (!watchParty.roomId) {
    return (
      <LobbyScreen
        initialRoomCode={initialRoomCode}
        initialError={watchParty.restoreError}
        connectionStatus={status}
        connectionError={connectionError}
        onReconnect={reconnectNow}
        onCreateRoom={watchParty.createRoom}
        onJoinRoom={watchParty.joinRoom}
      />
    );
  }

  return (
    <CinemaRoom
      roomId={watchParty.roomId}
      displayName={watchParty.displayName}
      currentClientId={watchParty.clientId}
      participants={watchParty.participants}
      media={watchParty.media}
      playback={watchParty.playback}
      messages={watchParty.messages}
      toasts={watchParty.toasts}
      floatingReactions={watchParty.floatingReactions}
      remoteCommand={watchParty.remoteCommand}
      localObjectUrl={watchParty.localObjectUrl}
      localFileName={watchParty.localFileName}
      connectionStatus={status}
      playbackSnapshotGetterRef={watchParty.playbackSnapshotGetterRef}
      onLoadRemoteMedia={watchParty.setRemoteMedia}
      onSelectLocalFile={watchParty.setLocalVideoFile}
      onPlay={watchParty.emitPlay}
      onPause={watchParty.emitPause}
      onSeek={watchParty.emitSeek}
      onRateChange={watchParty.emitRateChange}
      onRequestSync={watchParty.requestSync}
      onSendMessage={watchParty.sendChatMessage}
      onSendReaction={watchParty.sendReaction}
      onLeaveRoom={watchParty.leaveRoom}
    />
  );
}

export default App;
