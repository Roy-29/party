import Hls from 'hls.js';
import {
  AlertTriangle,
  ExternalLink,
  Film,
  FolderOpen,
  Maximize,
  MessageSquare,
  Minimize,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Send,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type MutableRefObject,
} from 'react';
import type { RemoteSyncCommand } from '../hooks/useWatchParty';
import {
  QUICK_REACTIONS,
  type ChatMessage,
  type FloatingReaction,
  type MediaSourceState,
  type PlaybackState,
  type StatusToast,
} from '../types/watchParty';
import { resolveDriveCheckUrl, resolveDriveProxyUrl } from '../utils/driveParser';
import { formatBytes, formatClockTime, formatTimestamp } from '../utils/timeFormat';
import { FloatingReactions } from './FloatingReactions';
import { StatusToasts } from './StatusToasts';

interface VideoPlayerProps {
  media: MediaSourceState | null;
  playback: PlaybackState;
  localObjectUrl: string | null;
  localFileName: string | null;
  remoteCommand: RemoteSyncCommand | null;
  toasts: StatusToast[];
  floatingReactions: FloatingReaction[];
  messages: ChatMessage[];
  currentUserName: string;
  currentClientId: string;
  chatDisabled: boolean;
  playbackSnapshotGetterRef: MutableRefObject<
    (() => { isPlaying: boolean; currentTime: number; playbackRate: number }) | null
  >;
  onPlay: (currentTime: number, playbackRate: number) => void;
  onPause: (currentTime: number) => void;
  onSeek: (currentTime: number) => void;
  onRateChange: (playbackRate: number, currentTime: number) => void;
  onRequestSync: () => void;
  onSelectLocalFile: (file: File, shareWithRoom: boolean) => void;
  onSwitchDriveToEmbed: () => void;
  onOpenMediaModal: () => void;
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function VideoPlayer({
  media,
  playback,
  localObjectUrl,
  localFileName,
  remoteCommand,
  toasts,
  floatingReactions,
  messages,
  currentUserName,
  currentClientId,
  chatDisabled,
  playbackSnapshotGetterRef,
  onPlay,
  onPause,
  onSeek,
  onRateChange,
  onRequestSync,
  onSelectLocalFile,
  onSwitchDriveToEmbed,
  onOpenMediaModal,
  onSendMessage,
  onSendReaction,
}: VideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const guestFileInputRef = useRef<HTMLInputElement | null>(null);

  // Anti-looping refs: prevent remote updates from triggering outbound socket emits
  const isApplyingRemoteRef = useRef(false);
  const remoteGuardUntilRef = useRef(0);
  const pendingRemoteSeekTargetRef = useRef<number | null>(null);
  const pendingRemoteSeekTimerRef = useRef<number | null>(null);
  const pendingRemotePlayRef = useRef(false);
  const pendingRemotePauseRef = useRef(false);
  const pendingRemoteRateRef = useRef<number | null>(null);
  const pendingRemoteCommandRef = useRef<RemoteSyncCommand | null>(null);
  const hideControlsTimerRef = useRef<number | null>(null);
  const playingSinceRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isPseudoFullscreen, setIsPseudoFullscreen] = useState(false);
  const effectiveFullscreen = isFullscreen || isPseudoFullscreen;
  const [showControls, setShowControls] = useState(true);
  const [isBuffering, setIsBuffering] = useState(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  const [unsupportedAudio, setUnsupportedAudio] = useState(false);
  const [audioWarningDismissed, setAudioWarningDismissed] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [mutedByAutoplay, setMutedByAutoplay] = useState(false);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [hoverPercent, setHoverPercent] = useState(0);
  const [overlayChatOpen, setOverlayChatOpen] = useState(false);
  const [overlayDraft, setOverlayDraft] = useState('');
  const [unreadCount, setUnreadCount] = useState(0);
  const prevMsgCountRef = useRef(messages.length);
  const overlayChatEndRef = useRef<HTMLDivElement | null>(null);

  // Embed fallback stopwatch state (for Drive /preview iframe mode)
  const [embedElapsed, setEmbedElapsed] = useState(playback.currentTime);

  useEffect(() => {
    if (messages.length > prevMsgCountRef.current) {
      if (!overlayChatOpen && effectiveFullscreen) {
        setUnreadCount((c) => c + (messages.length - prevMsgCountRef.current));
      }
    }
    prevMsgCountRef.current = messages.length;
    if (overlayChatOpen) {
      overlayChatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, overlayChatOpen, effectiveFullscreen]);

  useEffect(() => {
    if (!media) {
      setIsPseudoFullscreen(false);
    }
  }, [media]);

  useEffect(() => {
    if (!effectiveFullscreen) {
      setOverlayChatOpen(false);
      setUnreadCount(0);
    }
  }, [effectiveFullscreen]);

  const handleOverlayChatSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!overlayDraft.trim() || chatDisabled) return;
    onSendMessage(overlayDraft);
    setOverlayDraft('');
  };

  const apiBaseUrl = (import.meta.env.VITE_SOCKET_URL || '').trim();

  const resolvedVideoSrc = useMemo(() => {
    if (!media || media.playbackMode === 'embed') return null;
    if (media.sourceType === 'local') return localObjectUrl;
    if (media.sourceType === 'gdrive' && media.fileId) {
      return resolveDriveProxyUrl(media.fileId, apiBaseUrl);
    }
    return media.streamUrl || null;
  }, [media, localObjectUrl, apiBaseUrl]);

  const needsLocalFileMatch =
    media?.sourceType === 'local' && !localObjectUrl;

  // Register live snapshot getter so host can report exact timestamp on sync-request
  useEffect(() => {
    playbackSnapshotGetterRef.current = () => {
      const video = videoRef.current;
      if (video && media?.playbackMode !== 'embed') {
        return {
          isPlaying: !video.paused,
          currentTime: video.currentTime || 0,
          playbackRate: video.playbackRate || 1,
        };
      }
      return {
        isPlaying: playback.isPlaying,
        currentTime: embedElapsed,
        playbackRate: playback.playbackRate,
      };
    };
  }, [playbackSnapshotGetterRef, media, playback.isPlaying, playback.playbackRate, embedElapsed]);

  // Attach HLS or direct source cleanly
  useEffect(() => {
    const video = videoRef.current;
    setStreamError(null);
    setUnsupportedAudio(false);
    setAudioWarningDismissed(false);
    setAutoplayBlocked(false);
    setMutedByAutoplay(false);
    playingSinceRef.current = null;

    if (hlsRef.current) {
      hlsRef.current.destroy();
      hlsRef.current = null;
    }

    if (!video || !resolvedVideoSrc) return;

    const isHls = resolvedVideoSrc.toLowerCase().includes('.m3u8');
    if (isHls && Hls.isSupported()) {
      const hls = new Hls({ enableWorker: true });
      hls.loadSource(resolvedVideoSrc);
      hls.attachMedia(video);
      hls.on(Hls.Events.ERROR, (_event, data) => {
        if (data.fatal) {
          setStreamError('HLS stream failed to load. Check CORS or stream availability.');
        }
      });
      hlsRef.current = hls;
    } else {
      video.src = resolvedVideoSrc;
      video.load();
    }

    return () => {
      if (hlsRef.current) {
        hlsRef.current.destroy();
        hlsRef.current = null;
      }
    };
  }, [resolvedVideoSrc]);

  // Helper to run programmatic video mutations inside anti-looping guard
  const runWithRemoteGuard = useCallback((fn: () => void, seekTarget?: number) => {
    isApplyingRemoteRef.current = true;
    remoteGuardUntilRef.current = Date.now() + 750;
    if (typeof seekTarget === 'number' && Number.isFinite(seekTarget)) {
      pendingRemoteSeekTargetRef.current = seekTarget;
      if (pendingRemoteSeekTimerRef.current) {
        window.clearTimeout(pendingRemoteSeekTimerRef.current);
      }
      pendingRemoteSeekTimerRef.current = window.setTimeout(() => {
        pendingRemoteSeekTargetRef.current = null;
      }, 5000);
    }
    try {
      fn();
    } finally {
      window.setTimeout(() => {
        isApplyingRemoteRef.current = false;
      }, 80);
    }
  }, []);

  // Attempt remote play with automatic muted fallback if browser blocks unmuted autoplay
  const attemptRemotePlay = useCallback((video: HTMLVideoElement) => {
    pendingRemotePlayRef.current = true;
    pendingRemotePauseRef.current = false;
    video
      .play()
      .then(() => {
        setIsPlaying(true);
        setAutoplayBlocked(false);
      })
      .catch(() => {
        if (!video.muted) {
          video.muted = true;
          setIsMuted(true);
          setMutedByAutoplay(true);
          pendingRemotePlayRef.current = true;
          video
            .play()
            .then(() => {
              setIsPlaying(true);
              setAutoplayBlocked(false);
            })
            .catch(() => {
              pendingRemotePlayRef.current = false;
              setMutedByAutoplay(false);
              setAutoplayBlocked(true);
            });
        } else {
          pendingRemotePlayRef.current = false;
          setAutoplayBlocked(true);
        }
      });
  }, []);

  // Apply incoming remote sync commands cleanly without echo loops
  const applyRemoteCommandToVideo = useCallback(
    (cmd: RemoteSyncCommand) => {
      const video = videoRef.current;
      if (!video || !resolvedVideoSrc || video.readyState === 0) {
        pendingRemoteCommandRef.current = cmd;
        return;
      }
      pendingRemoteCommandRef.current = null;

      const drift = Math.abs((video.currentTime || 0) - cmd.currentTime);
      const driftThreshold = cmd.type === 'heartbeat' ? 1.8 : 0.45;
      const shouldSeek =
        Number.isFinite(cmd.currentTime) &&
        (drift > driftThreshold || cmd.type === 'seek' || cmd.type === 'sync');

      const wantsPlay =
        cmd.type === 'play' ||
        ((cmd.type === 'sync' || cmd.type === 'heartbeat') && cmd.isPlaying === true);
      const wantsPause =
        cmd.type === 'pause' ||
        ((cmd.type === 'sync' || cmd.type === 'heartbeat') && cmd.isPlaying === false);

      runWithRemoteGuard(
        () => {
          if (typeof cmd.playbackRate === 'number' && video.playbackRate !== cmd.playbackRate) {
            pendingRemoteRateRef.current = cmd.playbackRate;
            video.playbackRate = cmd.playbackRate;
            setPlaybackRate(cmd.playbackRate);
          }

          if (shouldSeek) {
            const target = Math.max(0, cmd.currentTime);
            video.currentTime = target;
            setCurrentTime(target);
          }

          if (wantsPlay && video.paused) {
            attemptRemotePlay(video);
          } else if (wantsPause && !video.paused) {
            pendingRemotePauseRef.current = true;
            pendingRemotePlayRef.current = false;
            video.pause();
            setIsPlaying(false);
            setAutoplayBlocked(false);
          }
        },
        shouldSeek ? Math.max(0, cmd.currentTime) : undefined,
      );
    },
    [resolvedVideoSrc, runWithRemoteGuard, attemptRemotePlay],
  );

  useEffect(() => {
    if (!remoteCommand) return;

    if (media?.playbackMode === 'embed') {
      setEmbedElapsed(remoteCommand.currentTime);
      return;
    }

    applyRemoteCommandToVideo(remoteCommand);
  }, [remoteCommand, media?.playbackMode, applyRemoteCommandToVideo]);

  // Keep embed cue stopwatch ticking when Drive embed mode is active
  useEffect(() => {
    if (media?.playbackMode !== 'embed') return;
    setEmbedElapsed(playback.currentTime);
    if (!playback.isPlaying) return;

    const timer = window.setInterval(() => {
      setEmbedElapsed((prev) => prev + 0.5 * playback.playbackRate);
    }, 500);
    return () => window.clearInterval(timer);
  }, [media?.playbackMode, playback.isPlaying, playback.currentTime, playback.playbackRate]);

  // Fullscreen listener
  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  const revealControls = useCallback(() => {
    setShowControls(true);
    if (hideControlsTimerRef.current) {
      window.clearTimeout(hideControlsTimerRef.current);
    }
    hideControlsTimerRef.current = window.setTimeout(() => {
      if (videoRef.current && !videoRef.current.paused) {
        setShowControls(false);
      }
    }, 2600);
  }, []);

  const isGuardActive = () =>
    isApplyingRemoteRef.current || Date.now() < remoteGuardUntilRef.current;

  const handleTogglePlay = useCallback(() => {
    const video = videoRef.current;
    if (!video || !resolvedVideoSrc) return;

    // Native <video> onPlay/onPause handlers emit the single outbound Socket.io event
    if (video.paused) {
      video
        .play()
        .then(() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
        })
        .catch(() => {});
    } else {
      video.pause();
      setIsPlaying(false);
    }
    revealControls();
  }, [resolvedVideoSrc, revealControls]);

  const handleSeekTo = useCallback(
    (targetTime: number) => {
      const video = videoRef.current;
      if (!video || !resolvedVideoSrc) return;
      const clamped = Math.max(0, Math.min(duration || Infinity, targetTime));
      video.currentTime = clamped;
      setCurrentTime(clamped);
      // Native <video> onSeeked handler emits the single outbound Socket.io event
      revealControls();
    },
    [resolvedVideoSrc, duration, revealControls],
  );

  const handleRateSelect = useCallback(
    (rate: number) => {
      const video = videoRef.current;
      if (!video) return;
      video.playbackRate = rate;
      setPlaybackRate(rate);
      // Native <video> onRateChange handler emits the single outbound Socket.io event
      revealControls();
    },
    [revealControls],
  );

  const handleToggleMute = useCallback(() => {
    const video = videoRef.current;
    if (!video) return;
    const nextMuted = !video.muted;
    video.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      setMutedByAutoplay(false);
    }
  }, []);

  const handleVolumeChange = (e: ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setVolume(val);
    if (videoRef.current) {
      videoRef.current.volume = val;
      videoRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const handleToggleFullscreen = useCallback(() => {
    const el = containerRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;

    if (isPseudoFullscreen) {
      setIsPseudoFullscreen(false);
      return;
    }

    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {
          if (video?.webkitEnterFullscreen) {
            video.webkitEnterFullscreen();
          } else {
            setIsPseudoFullscreen(true);
          }
        });
      } else if (video?.webkitEnterFullscreen) {
        video.webkitEnterFullscreen();
      } else {
        setIsPseudoFullscreen(true);
      }
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }, [isPseudoFullscreen]);

  const handleResumeAutoplay = () => {
    const video = videoRef.current;
    if (!video) return;
    runWithRemoteGuard(() => {
      pendingRemotePlayRef.current = true;
      video
        .play()
        .then(() => {
          setIsPlaying(true);
          setAutoplayBlocked(false);
          onRequestSync();
        })
        .catch(() => {
          pendingRemotePlayRef.current = false;
        });
    });
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onMouseMove={revealControls}
      onTouchStart={revealControls}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          if (overlayChatOpen) {
            setOverlayChatOpen(false);
            return;
          }
          if (isPseudoFullscreen) {
            setIsPseudoFullscreen(false);
            return;
          }
        }
        if (['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) return;
        if (e.code === 'Space') {
          e.preventDefault();
          handleTogglePlay();
        } else if (e.code === 'ArrowLeft') {
          e.preventDefault();
          handleSeekTo(currentTime - 10);
        } else if (e.code === 'ArrowRight') {
          e.preventDefault();
          handleSeekTo(currentTime + 10);
        } else if (e.key.toLowerCase() === 'f') {
          e.preventDefault();
          handleToggleFullscreen();
        } else if (e.key.toLowerCase() === 'm') {
          e.preventDefault();
          handleToggleMute();
        }
      }}
      className={
        isPseudoFullscreen
          ? 'group fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-black focus:outline-none'
          : 'group mx-auto flex w-full flex-col overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl focus:outline-none landscape:max-w-[calc((100dvh-110px)*16/9)] lg:landscape:max-w-full'
      }
    >
      <div
        className={
          effectiveFullscreen
            ? 'relative min-h-0 w-full flex-1 overflow-hidden bg-black'
            : 'relative aspect-video w-full overflow-hidden bg-black'
        }
      >
      {/* Subtle Toasts & Floating Reactions always sit above the stage */}
      <StatusToasts toasts={toasts} />
      <FloatingReactions reactions={floatingReactions} />

      {/* Fullscreen Chat & Quick Reactions Drawer */}
      {overlayChatOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute top-2 right-2 bottom-16 z-30 flex w-[min(86vw,320px)] flex-col overflow-hidden rounded-2xl border border-white/15 bg-zinc-950/90 shadow-2xl backdrop-blur-lg sm:top-3 sm:right-3 sm:bottom-20 sm:w-80"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
              <MessageSquare className="h-3.5 w-3.5 text-amber-400" />
              <span>Party Chat</span>
            </div>
            <button
              type="button"
              onClick={() => setOverlayChatOpen(false)}
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between border-b border-white/10 px-2.5 py-1.5">
            {QUICK_REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                disabled={chatDisabled}
                onClick={() => onSendReaction(emoji)}
                className="flex h-7 w-9 items-center justify-center rounded-lg text-base transition hover:scale-110 hover:bg-white/10"
              >
                {emoji}
              </button>
            ))}
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-2.5 text-xs">
            {messages.map((msg) => {
              if (msg.senderRole === 'system') {
                return (
                  <div key={msg.id} className="text-center text-[10px] text-zinc-400">
                    {msg.text}
                  </div>
                );
              }
              const isSelf = msg.senderClientId
                ? msg.senderClientId === currentClientId
                : msg.senderName === currentUserName;
              return (
                <div key={msg.id} className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}>
                  <span className="mb-0.5 text-[10px] text-zinc-400">
                    {isSelf ? 'You' : msg.senderName} · {formatClockTime(msg.timestamp)}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-xl px-2.5 py-1.5 text-xs wrap-break-word ${
                      isSelf
                        ? 'bg-amber-500 font-medium text-zinc-950'
                        : 'bg-zinc-800/90 text-zinc-100'
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              );
            })}
            <div ref={overlayChatEndRef} />
          </div>

          <form
            onSubmit={handleOverlayChatSubmit}
            className="flex items-center gap-1.5 border-t border-white/10 p-2"
          >
            <input
              type="text"
              value={overlayDraft}
              onChange={(e) => setOverlayDraft(e.target.value)}
              disabled={chatDisabled}
              placeholder="Chat..."
              className="flex-1 rounded-lg border border-white/10 bg-zinc-900/90 px-2.5 py-1.5 text-base text-zinc-100 outline-none focus:ring-2 focus:ring-amber-500/50 sm:text-xs"
            />
            <button
              type="submit"
              disabled={chatDisabled || !overlayDraft.trim()}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-500 text-zinc-950 disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Case 1: No media loaded yet */}
      {!media && (
        <div className="flex h-full w-full flex-col items-center justify-center bg-[radial-gradient(ellipse_at_top,rgba(245,158,11,0.12),transparent_65%)] p-6 text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <Film className="h-7 w-7" />
          </div>
          <h3 className="text-base font-semibold text-zinc-100 sm:text-lg">
            Theater Ready — Load a Movie
          </h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
            Paste a Google Drive share link, a direct <code className="text-zinc-300">.mp4</code> /{' '}
            <code className="text-zinc-300">.m3u8</code> URL, or pick a local video file to start
            watching in sync.
          </p>
          <button
            type="button"
            onClick={onOpenMediaModal}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400 sm:text-sm"
          >
            <SlidersHorizontal className="h-4 w-4" />
            <span>Choose Video Source</span>
          </button>
        </div>
      )}

      {/* Case 2: Guest needs to pick matching local video file */}
      {media && needsLocalFileMatch && (
        <div className="flex h-full w-full flex-col items-center justify-center bg-zinc-950 p-6 text-center">
          <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-400">
            <FolderOpen className="h-6 w-6" />
          </div>
          <h3 className="text-base font-semibold text-zinc-100">Local File Sync Mode</h3>
          <p className="mt-1.5 max-w-md text-xs leading-relaxed text-zinc-400 sm:text-sm">
            {media.updatedBy} loaded{' '}
            <span className="font-medium text-zinc-200">{media.fileName}</span>
            {media.fileSize ? ` (${formatBytes(media.fileSize)})` : ''}. Select your matching local
            copy to sync timestamps automatically.
          </p>
          <input
            ref={guestFileInputRef}
            type="file"
            accept="video/*,.mkv,.mp4,.webm,.mov"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onSelectLocalFile(file, false);
                window.setTimeout(() => onRequestSync(), 350);
              }
            }}
          />
          <button
            type="button"
            onClick={() => guestFileInputRef.current?.click()}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
          >
            <FolderOpen className="h-4 w-4" />
            <span>Select Matching Local File</span>
          </button>
        </div>
      )}

      {/* Case 3: Google Drive Preview Embed fallback mode (full 16:9 stage) */}
      {media && media.playbackMode === 'embed' && media.embedUrl && (
        <iframe
          src={media.embedUrl}
          allow="autoplay; fullscreen"
          allowFullScreen
          title={media.title || 'Google Drive Preview'}
          className="h-full w-full border-0"
        />
      )}

      {/* Case 4: Standard Synced HTML5 Video Player */}
      {media && media.playbackMode === 'video' && resolvedVideoSrc && (
        <>
          <video
            ref={videoRef}
            playsInline
            preload="metadata"
            onClick={handleTogglePlay}
            onLoadedMetadata={() => {
              const video = videoRef.current;
              if (!video) return;
              setDuration(video.duration || 0);
              setStreamError(null);
              video.muted = isMuted;
              video.volume = volume;

              const pendingCmd = pendingRemoteCommandRef.current;
              if (pendingCmd) {
                pendingRemoteCommandRef.current = null;
                applyRemoteCommandToVideo(pendingCmd);
                return;
              }

              const liveTarget = playback.isPlaying
                ? playback.currentTime +
                  Math.max(0, (Date.now() - playback.updatedAt) / 1000) * playback.playbackRate
                : playback.currentTime;
              const clampedTarget =
                video.duration > 0 ? Math.min(video.duration, Math.max(0, liveTarget)) : Math.max(0, liveTarget);

              runWithRemoteGuard(
                () => {
                  if (video.playbackRate !== playback.playbackRate) {
                    pendingRemoteRateRef.current = playback.playbackRate;
                    video.playbackRate = playback.playbackRate;
                    setPlaybackRate(playback.playbackRate);
                  }
                  if (clampedTarget > 0.5) {
                    video.currentTime = clampedTarget;
                    setCurrentTime(clampedTarget);
                  }
                  if (playback.isPlaying && video.paused) {
                    attemptRemotePlay(video);
                  }
                },
                clampedTarget > 0.5 ? clampedTarget : undefined,
              );
            }}
            onCanPlay={() => {
              const video = videoRef.current;
              if (!video || !playback.isPlaying || !video.paused || autoplayBlocked) return;
              runWithRemoteGuard(() => {
                attemptRemotePlay(video);
              });
            }}
            onTimeUpdate={() => {
              const video = videoRef.current;
              if (!video) return;
              setCurrentTime(video.currentTime);

              const mediaEl = video as HTMLVideoElement & {
                webkitAudioDecodedByteCount?: number;
                mozHasAudio?: boolean;
                audioTracks?: { length: number };
              };
              if (
                typeof mediaEl.webkitAudioDecodedByteCount === 'number' &&
                mediaEl.webkitAudioDecodedByteCount > 0
              ) {
                if (unsupportedAudio) setUnsupportedAudio(false);
                return;
              }

              // Detect silent playback caused by unsupported AC3/DTS/E-AC3 audio codecs in browsers
              const playedMs = playingSinceRef.current ? Date.now() - playingSinceRef.current : 0;
              if (
                !unsupportedAudio &&
                !audioWarningDismissed &&
                !video.paused &&
                playedMs > 2200 &&
                !video.muted &&
                video.volume > 0
              ) {
                const hasZeroDecodedAudio =
                  (typeof mediaEl.webkitAudioDecodedByteCount === 'number' &&
                    mediaEl.webkitAudioDecodedByteCount === 0) ||
                  mediaEl.mozHasAudio === false ||
                  (mediaEl.audioTracks && mediaEl.audioTracks.length === 0);

                if (hasZeroDecodedAudio) {
                  setUnsupportedAudio(true);
                }
              }
            }}
            onVolumeChange={() => {
              const video = videoRef.current;
              if (!video) return;
              setIsMuted(video.muted || video.volume === 0);
              setVolume(video.volume);
            }}
            onWaiting={() => {
              setIsBuffering(true);
              playingSinceRef.current = null;
            }}
            onPlaying={() => {
              setIsBuffering(false);
              setIsPlaying(true);
              if (playingSinceRef.current === null) {
                playingSinceRef.current = Date.now();
              }
            }}
            onPlay={() => {
              setIsPlaying(true);
              if (pendingRemotePlayRef.current) {
                pendingRemotePlayRef.current = false;
                return;
              }
              if (!isGuardActive() && videoRef.current) {
                onPlay(videoRef.current.currentTime, videoRef.current.playbackRate);
              }
            }}
            onPause={() => {
              setIsPlaying(false);
              playingSinceRef.current = null;
              if (pendingRemotePauseRef.current) {
                pendingRemotePauseRef.current = false;
                return;
              }
              if (!isGuardActive() && videoRef.current && !videoRef.current.ended) {
                onPause(videoRef.current.currentTime);
              }
            }}
            onSeeked={() => {
              const video = videoRef.current;
              if (!video) return;
              if (
                pendingRemoteSeekTargetRef.current !== null &&
                Math.abs(video.currentTime - pendingRemoteSeekTargetRef.current) < 1.5
              ) {
                pendingRemoteSeekTargetRef.current = null;
                if (pendingRemoteSeekTimerRef.current) {
                  window.clearTimeout(pendingRemoteSeekTimerRef.current);
                  pendingRemoteSeekTimerRef.current = null;
                }
                return;
              }
              if (!isGuardActive()) {
                onSeek(video.currentTime);
              }
            }}
            onRateChange={() => {
              const video = videoRef.current;
              if (!video) return;
              if (
                pendingRemoteRateRef.current !== null &&
                Math.abs(video.playbackRate - pendingRemoteRateRef.current) < 0.01
              ) {
                pendingRemoteRateRef.current = null;
                return;
              }
              if (!isGuardActive()) {
                setPlaybackRate(video.playbackRate);
                onRateChange(video.playbackRate, video.currentTime);
              }
            }}
            onError={() => {
              setIsBuffering(false);
              if (media.sourceType === 'gdrive' && media.fileId) {
                setStreamError('Checking Google Drive stream availability...');
                fetch(resolveDriveCheckUrl(media.fileId, apiBaseUrl))
                  .then((r) => r.json())
                  .then((data: { ok?: boolean; error?: string; contentType?: string }) => {
                    if (data && data.ok === false && data.error) {
                      setStreamError(data.error);
                    } else {
                      setStreamError(
                        `Google Drive returned stream (${data?.contentType || 'video'}), which this browser cannot decode (common for .mkv / HEVC / AC3 files). Switch to Drive Preview Embed or Local File Sync.`,
                      );
                    }
                  })
                  .catch(() => {
                    setStreamError(
                      'Could not load the Google Drive stream. Ensure sharing is set to "Anyone with the link", or switch to Drive Preview Embed / Local File Sync.',
                    );
                  });
              } else {
                setStreamError(
                  'This video stream could not be played in the browser. Verify the URL is public and CORS-enabled, or use Local File Sync.',
                );
              }
            }}
            className="h-full w-full cursor-pointer bg-black object-contain"
          />

          {/* Buffering indicator */}
          {isBuffering && !streamError && (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/25">
              <div className="h-10 w-10 animate-spin rounded-full border-2 border-amber-400 border-t-transparent" />
            </div>
          )}

          {/* Silent / Unsupported Audio Codec Banner (AC3 / DTS / MKV) */}
          {unsupportedAudio && !audioWarningDismissed && !streamError && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-3 left-3 right-3 z-30 mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-zinc-950/90 px-3.5 py-2.5 text-xs text-zinc-100 shadow-xl backdrop-blur-md"
            >
              <div className="flex items-center gap-2">
                <VolumeX className="h-4 w-4 shrink-0 text-amber-400" />
                <span>
                  No audio detected — this video&apos;s audio track (e.g. Dolby AC3/DTS) isn&apos;t
                  decoded natively by the browser.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {media.sourceType === 'gdrive' && media.embedUrl && (
                  <button
                    type="button"
                    onClick={onSwitchDriveToEmbed}
                    className="rounded-lg bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-zinc-950 transition hover:bg-amber-400"
                  >
                    Switch to Drive Preview (With Sound)
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAudioWarningDismissed(true)}
                  className="rounded-lg bg-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/20"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {/* Muted-by-autoplay Unmute Pill */}
          {mutedByAutoplay && !autoplayBlocked && !streamError && (
            <div className="pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  const video = videoRef.current;
                  if (!video) return;
                  video.muted = false;
                  if (video.volume === 0) video.volume = 1;
                  setIsMuted(false);
                  setMutedByAutoplay(false);
                }}
                className="pointer-events-auto flex items-center gap-2 rounded-full border border-amber-400/50 bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 shadow-xl transition hover:bg-amber-400 active:scale-95"
              >
                <VolumeX className="h-4 w-4" />
                <span>Muted by browser — Tap to Unmute</span>
              </button>
            </div>
          )}

          {/* Browser autoplay block prompt */}
          {autoplayBlocked && !streamError && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs">
              <button
                type="button"
                onClick={handleResumeAutoplay}
                className="flex items-center gap-2.5 rounded-2xl bg-amber-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-xl transition hover:bg-amber-400"
              >
                <Play className="h-5 w-5 fill-current" />
                <span>Tap to Join Live Playback ({formatTimestamp(playback.currentTime)})</span>
              </button>
            </div>
          )}

          {/* Stream Error / Drive Fallback Guidance */}
          {streamError && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-zinc-950/95 p-5">
              <div className="max-w-lg rounded-2xl border border-amber-500/30 bg-zinc-900 p-5 text-left shadow-2xl">
                <div className="flex items-start gap-3">
                  <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
                  <div>
                    <h4 className="text-sm font-semibold text-zinc-100">
                      Direct Stream Unavailable
                    </h4>
                    <p className="mt-1 text-xs leading-relaxed text-zinc-400">{streamError}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-2">
                  {media.sourceType === 'gdrive' && media.embedUrl && (
                    <button
                      type="button"
                      onClick={onSwitchDriveToEmbed}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Switch to Drive Preview Embed</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenMediaModal}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-zinc-800 px-3.5 py-2 text-xs font-medium text-zinc-100 transition hover:bg-zinc-700"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-amber-400" />
                    <span>Use Local File or Direct URL</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Custom Cinema Controls Overlay */}
          {!streamError && (
            <div
              className={`absolute inset-x-0 bottom-0 z-10 bg-linear-to-t from-black/95 via-black/70 to-transparent px-3 pt-10 pb-3 transition-opacity duration-200 sm:px-4 ${
                showControls || !isPlaying ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              {/* Title pill */}
              {(media.title || localFileName) && (
                <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-300">
                  <span className="truncate font-medium">
                    {localFileName || media.title}
                  </span>
                  <span className="ml-2 shrink-0 rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider text-zinc-300">
                    {media.sourceType === 'local'
                      ? 'Local Sync'
                      : media.sourceType === 'gdrive'
                        ? 'Google Drive'
                        : 'Direct Stream'}
                  </span>
                </div>
              )}

              {/* Scrubbable Progress Timeline (mouse + touch-drag) */}
              <div
                className="relative mb-2 flex h-7 touch-none cursor-pointer items-center sm:mb-2.5 sm:h-5"
                onMouseMove={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  setHoverPercent(pct * 100);
                  setHoverTime(pct * (duration || 0));
                }}
                onMouseLeave={() => setHoverTime(null)}
                onClick={(e) => {
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  if (duration > 0) handleSeekTo(pct * duration);
                }}
                onTouchStart={(e) => {
                  const touch = e.touches[0];
                  if (!touch || duration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
                  setHoverPercent(pct * 100);
                  setHoverTime(pct * duration);
                }}
                onTouchMove={(e) => {
                  const touch = e.touches[0];
                  if (!touch || duration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
                  setHoverPercent(pct * 100);
                  setHoverTime(pct * duration);
                }}
                onTouchEnd={(e) => {
                  const touch = e.changedTouches[0];
                  setHoverTime(null);
                  if (!touch || duration <= 0) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const pct = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
                  handleSeekTo(pct * duration);
                }}
              >
                {hoverTime !== null && duration > 0 && (
                  <div
                    style={{ left: `${hoverPercent}%` }}
                    className="pointer-events-none absolute -top-7 -translate-x-1/2 rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-100 ring-1 ring-white/15"
                  >
                    {formatTimestamp(hoverTime, duration >= 3600)}
                  </div>
                )}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/20 transition-all group-hover:h-2">
                  <div
                    style={{ width: `${progressPercent}%` }}
                    className="h-full rounded-full bg-amber-500 transition-[width] duration-75"
                  />
                </div>
              </div>

              {/* Action Buttons Row */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-zinc-950 transition hover:bg-amber-400"
                  >
                    {isPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="h-4 w-4 fill-current pl-0.5" />
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSeekTo(currentTime - 10)}
                    title="Rewind 10s"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition hover:bg-white/10"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>

                  <button
                    type="button"
                    onClick={() => handleSeekTo(currentTime + 10)}
                    title="Forward 10s"
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition hover:bg-white/10"
                  >
                    <RotateCw className="h-4 w-4" />
                  </button>

                  {/* Volume / Mute */}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleToggleMute}
                      aria-label={isMuted ? 'Unmute' : 'Mute'}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition hover:bg-white/10"
                    >
                      {isMuted || volume === 0 ? (
                        <VolumeX className="h-4 w-4 text-zinc-400" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </button>
                    <input
                      type="range"
                      min={0}
                      max={1}
                      step={0.05}
                      value={isMuted ? 0 : volume}
                      onChange={handleVolumeChange}
                      className="hidden h-1 w-16 cursor-pointer accent-amber-500 sm:block"
                    />
                  </div>

                  {/* Timestamps */}
                  <span className="ml-1 font-mono text-[11px] text-zinc-200 tabular-nums sm:text-xs">
                    {formatTimestamp(currentTime, duration >= 3600)}{' '}
                    <span className="text-zinc-500">/</span>{' '}
                    <span className="text-zinc-400">
                      {formatTimestamp(duration, duration >= 3600)}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  {/* Playback Rate */}
                  <select
                    aria-label="Playback speed"
                    value={playbackRate}
                    onChange={(e) => handleRateSelect(Number(e.target.value))}
                    className="h-8 cursor-pointer rounded-lg border border-white/10 bg-zinc-900/90 px-2 font-mono text-[11px] text-zinc-200 outline-none focus:ring-2 focus:ring-amber-500/50"
                  >
                    {PLAYBACK_RATES.map((r) => (
                      <option key={r} value={r}>
                        {r}x
                      </option>
                    ))}
                  </select>

                  {/* Sync Now */}
                  <button
                    type="button"
                    onClick={onRequestSync}
                    title="Sync to friend's current timestamp"
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-900/80 px-2.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-300"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Sync</span>
                  </button>

                  {/* Overlay Chat Toggle (ideal in fullscreen) */}
                  <button
                    type="button"
                    onClick={() => {
                      setOverlayChatOpen((prev) => !prev);
                      setUnreadCount(0);
                    }}
                    title="Toggle in-player chat"
                    className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition ${
                      overlayChatOpen
                        ? 'bg-amber-500 text-zinc-950'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" />
                    {unreadCount > 0 && !overlayChatOpen && (
                      <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-zinc-950">
                        {unreadCount}
                      </span>
                    )}
                  </button>

                  {/* Fullscreen */}
                  <button
                    type="button"
                    onClick={handleToggleFullscreen}
                    aria-label={effectiveFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-zinc-200 transition hover:bg-white/10"
                  >
                    {effectiveFullscreen ? (
                      <Minimize className="h-4 w-4" />
                    ) : (
                      <Maximize className="h-4 w-4" />
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}
      </div>

      {/* Drive Embed Control Strip placed cleanly below the 16:9 stage so buttons never clip */}
      {media && media.playbackMode === 'embed' && media.embedUrl && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-white/10 bg-zinc-950 px-3 py-2 text-xs text-zinc-300">
          <div className="flex items-center gap-2">
            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
              Drive Embed
            </span>
            <span className="text-[11px] text-zinc-400 sm:text-xs">
              Cue:{' '}
              <strong className="font-mono text-zinc-100">{formatTimestamp(embedElapsed)}</strong>
            </span>
            <span className="hidden text-[11px] text-zinc-500 md:inline">
              · Manual sync (Google iframe blocks auto-sync)
            </span>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() =>
                playback.isPlaying ? onPause(embedElapsed) : onPlay(embedElapsed, 1)
              }
              className="rounded-lg border border-white/10 bg-zinc-800 px-2.5 py-1 text-[11px] font-medium text-zinc-100 hover:bg-zinc-700"
            >
              {playback.isPlaying ? 'Pause Cue' : 'Start Cue'}
            </button>
            <button
              type="button"
              onClick={onOpenMediaModal}
              className="rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-medium text-amber-300 hover:bg-amber-500/25"
            >
              Source
            </button>
            <button
              type="button"
              onClick={() => {
                setOverlayChatOpen((prev) => !prev);
                setUnreadCount(0);
              }}
              title="Toggle in-player chat"
              className={`relative flex h-7 w-7 items-center justify-center rounded-lg transition ${
                overlayChatOpen
                  ? 'bg-amber-500 text-zinc-950'
                  : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
              }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              {unreadCount > 0 && !overlayChatOpen && (
                <span className="absolute -top-1 -right-1 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-zinc-950">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              aria-label={effectiveFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
              className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-800 text-zinc-200 hover:bg-zinc-700"
            >
              {effectiveFullscreen ? (
                <Minimize className="h-3.5 w-3.5" />
              ) : (
                <Maximize className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
