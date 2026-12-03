import { X } from 'lucide-react';
import { useState } from 'react';
import type { RemoteSyncCommand } from '../hooks/useWatchParty';
import type {
  ChatMessage,
  ConnectionStatus,
  FloatingReaction,
  MediaSourceState,
  Participant,
  PlaybackState,
  StatusToast,
} from '../types/watchParty';
import { ChatPanel } from './ChatPanel';
import { HeaderBar } from './HeaderBar';
import { MediaSourcePanel } from './MediaSourcePanel';
import { VideoPlayer } from './VideoPlayer';

interface CinemaRoomProps {
  roomId: string;
  displayName: string;
  currentClientId: string;
  participants: Participant[];
  media: MediaSourceState | null;
  playback: PlaybackState;
  messages: ChatMessage[];
  toasts: StatusToast[];
  floatingReactions: FloatingReaction[];
  remoteCommand: RemoteSyncCommand | null;
  localObjectUrl: string | null;
  localFileName: string | null;
  connectionStatus: ConnectionStatus;
  playbackSnapshotGetterRef: React.MutableRefObject<
    (() => { isPlaying: boolean; currentTime: number; playbackRate: number }) | null
  >;
  onLoadRemoteMedia: (media: Omit<MediaSourceState, 'updatedBy' | 'updatedAt'>) => void;
  onSelectLocalFile: (file: File, shareWithRoom: boolean) => void;
  onPlay: (currentTime: number, playbackRate: number) => void;
  onPause: (currentTime: number) => void;
  onSeek: (currentTime: number) => void;
  onRateChange: (playbackRate: number, currentTime: number) => void;
  onRequestSync: () => void;
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
  onLeaveRoom: () => void;
}

export function CinemaRoom({
  roomId,
  displayName,
  currentClientId,
  participants,
  media,
  playback,
  messages,
  toasts,
  floatingReactions,
  remoteCommand,
  localObjectUrl,
  localFileName,
  connectionStatus,
  playbackSnapshotGetterRef,
  onLoadRemoteMedia,
  onSelectLocalFile,
  onPlay,
  onPause,
  onSeek,
  onRateChange,
  onRequestSync,
  onSendMessage,
  onSendReaction,
  onLeaveRoom,
}: CinemaRoomProps) {
  const [mediaModalOpen, setMediaModalOpen] = useState(false);

  const handleSwitchDriveToEmbed = () => {
    if (!media || media.sourceType !== 'gdrive') return;
    onLoadRemoteMedia({
      sourceType: 'gdrive',
      playbackMode: 'embed',
      rawUrl: media.rawUrl,
      fileId: media.fileId,
      streamUrl: media.streamUrl,
      embedUrl: media.embedUrl,
      title: media.title,
    });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-zinc-950 text-zinc-100">
      <HeaderBar
        roomId={roomId}
        participants={participants}
        currentClientId={currentClientId}
        connectionStatus={connectionStatus}
        onOpenMediaModal={() => setMediaModalOpen(true)}
        onLeaveRoom={onLeaveRoom}
      />

      {/* Main Cinema Grid: Sticky Video Stage on mobile + Side/Bottom Chat */}
      <main className="mx-auto flex w-full max-w-400 flex-1 flex-col gap-3 p-2.5 sm:gap-4 sm:p-5 lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-5">
        {/* Left: Video Stage & Inline Quick Media Strip */}
        <section className="flex flex-col gap-3">
          <div className={media ? 'portrait:sticky portrait:top-2 portrait:z-20 lg:static' : ''}>
            <VideoPlayer
              media={media}
              playback={playback}
              localObjectUrl={localObjectUrl}
              localFileName={localFileName}
              remoteCommand={remoteCommand}
              toasts={toasts}
              floatingReactions={floatingReactions}
              messages={messages}
              currentUserName={displayName}
              currentClientId={currentClientId}
              chatDisabled={connectionStatus !== 'connected'}
              playbackSnapshotGetterRef={playbackSnapshotGetterRef}
              onPlay={onPlay}
              onPause={onPause}
              onSeek={onSeek}
              onRateChange={onRateChange}
              onRequestSync={onRequestSync}
              onSelectLocalFile={onSelectLocalFile}
              onSwitchDriveToEmbed={handleSwitchDriveToEmbed}
              onOpenMediaModal={() => setMediaModalOpen(true)}
              onSendMessage={onSendMessage}
              onSendReaction={onSendReaction}
            />
          </div>

          {/* Quick Inline Drive Link Loader when no media loaded yet */}
          {!media && (
            <MediaSourcePanel
              currentMedia={media}
              onLoadRemoteMedia={onLoadRemoteMedia}
              onLoadLocalFile={(file) => onSelectLocalFile(file, true)}
            />
          )}
        </section>

        {/* Right / Bottom: Chat & Reactions */}
        <div className="flex min-h-80 flex-1 flex-col lg:h-[calc(100dvh-106px)] lg:flex-none">
          <ChatPanel
            messages={messages}
            currentUserName={displayName}
            currentClientId={currentClientId}
            disabled={connectionStatus !== 'connected'}
            onSendMessage={onSendMessage}
            onSendReaction={onSendReaction}
          />
        </div>
      </main>

      {/* Modal for changing video mid-party */}
      {mediaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="relative w-full max-w-xl">
            <button
              type="button"
              onClick={() => setMediaModalOpen(false)}
              aria-label="Close modal"
              className="absolute top-3 right-3 z-10 flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
            <MediaSourcePanel
              currentMedia={media}
              onLoadRemoteMedia={onLoadRemoteMedia}
              onLoadLocalFile={(file) => onSelectLocalFile(file, true)}
              onClose={() => setMediaModalOpen(false)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
