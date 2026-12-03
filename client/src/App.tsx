import { useEffect, useMemo } from 'react';
import { CinemaRoom } from './components/CinemaRoom';
import { LobbyScreen } from './components/LobbyScreen';
import { useSocket } from './hooks/useSocket';
import { useWatchParty } from './hooks/useWatchParty';

export function App() {
  const { socket, status, connectionError, reconnectNow } = useSocket();
  const watchParty = useWatchParty(socket);

  const initialRoomCode = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return (params.get('room') || '').trim().toUpperCase();
    } catch {
      return '';
    }
  }, []);

  // Keep ?room=CODE synced in browser URL while inside a room
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      if (watchParty.roomId) {
        url.searchParams.set('room', watchParty.roomId);
      } else {
        url.searchParams.delete('room');
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore history errors
    }
  }, [watchParty.roomId]);

  if (!watchParty.roomId) {
    return (
      <LobbyScreen
        initialRoomCode={initialRoomCode}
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
