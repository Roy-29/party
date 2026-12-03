import { useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Film,
  FolderOpen,
  Globe,
  HardDrive,
  HelpCircle,
  Link2,
} from 'lucide-react';
import type { MediaSourceState } from '../types/watchParty';
import { parseGoogleDriveUrl, validateDirectVideoUrl } from '../utils/driveParser';
import { formatBytes } from '../utils/timeFormat';

type SourceTab = 'gdrive' | 'direct' | 'local';

interface MediaSourcePanelProps {
  currentMedia: MediaSourceState | null;
  onLoadRemoteMedia: (media: Omit<MediaSourceState, 'updatedBy' | 'updatedAt'>) => void;
  onLoadLocalFile: (file: File) => void;
  onClose?: () => void;
  compact?: boolean;
}

export function MediaSourcePanel({
  currentMedia,
  onLoadRemoteMedia,
  onLoadLocalFile,
  onClose,
  compact = false,
}: MediaSourcePanelProps) {
  const [activeTab, setActiveTab] = useState<SourceTab>(currentMedia?.sourceType || 'gdrive');
  const [driveInput, setDriveInput] = useState(
    currentMedia?.sourceType === 'gdrive' ? currentMedia.rawUrl || '' : '',
  );
  const [drivePreferEmbed, setDrivePreferEmbed] = useState(
    currentMedia?.playbackMode === 'embed',
  );
  const [directInput, setDirectInput] = useState(
    currentMedia?.sourceType === 'direct' ? currentMedia.streamUrl || '' : '',
  );
  const [customTitle, setCustomTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const liveDrivePreview = driveInput.trim() ? parseGoogleDriveUrl(driveInput) : null;

  const handleDriveSubmit = (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseGoogleDriveUrl(driveInput);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    setError(null);
    onLoadRemoteMedia({
      sourceType: 'gdrive',
      playbackMode: drivePreferEmbed ? 'embed' : 'video',
      rawUrl: parsed.rawUrl,
      fileId: parsed.fileId,
      streamUrl: parsed.streamUrl,
      embedUrl: parsed.embedUrl,
      title: customTitle.trim() || `Drive Video (${parsed.fileId.slice(0, 8)}…)`,
    });
    onClose?.();
  };

  const handleDirectSubmit = (e: FormEvent) => {
    e.preventDefault();
    const validated = validateDirectVideoUrl(directInput);
    if (!validated.ok) {
      setError(validated.error);
      return;
    }
    setError(null);
    onLoadRemoteMedia({
      sourceType: 'direct',
      playbackMode: 'video',
      rawUrl: validated.url,
      streamUrl: validated.url,
      title: customTitle.trim() || validated.url.split('/').pop()?.split('?')[0] || 'Direct Stream',
    });
    onClose?.();
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-zinc-900/90 p-4 shadow-xl backdrop-blur-md sm:p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Film className="h-4 w-4 text-amber-400" />
          <h3 className="text-sm font-semibold text-zinc-100">Load Movie or Video</h3>
        </div>
        <button
          type="button"
          onClick={() => setShowHelp((prev) => !prev)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-zinc-800/70 px-2.5 py-1 text-xs text-zinc-300 transition hover:border-white/20 hover:text-white"
        >
          <HelpCircle className="h-3.5 w-3.5 text-amber-400" />
          <span>Drive Playback Tips</span>
        </button>
      </div>

      {/* Tabs */}
      <div className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-zinc-950/70 p-1">
        <button
          type="button"
          onClick={() => {
            setActiveTab('gdrive');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
            activeTab === 'gdrive'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <HardDrive className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Google Drive</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('direct');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
            activeTab === 'direct'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Globe className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Direct URL</span>
        </button>
        <button
          type="button"
          onClick={() => {
            setActiveTab('local');
            setError(null);
          }}
          className={`flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-[11px] font-medium transition sm:gap-1.5 sm:px-2.5 sm:text-xs ${
            activeTab === 'local'
              ? 'bg-amber-500 text-zinc-950 shadow-sm'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <FolderOpen className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">Local File</span>
        </button>
      </div>

      {showHelp && (
        <div className="mb-4 rounded-xl border border-amber-500/25 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100/90">
          <p className="font-semibold text-amber-300">How Google Drive Sync Works</p>
          <ul className="mt-1.5 list-disc space-y-1 pl-4 text-zinc-300">
            <li>
              Set your Drive file sharing permission to{' '}
              <span className="font-medium text-white">&ldquo;Anyone with the link&rdquo;</span>.
            </li>
            <li>
              For smaller files (&lt;100 MB), SyncStream streams directly in the synced HTML5 player
              with full Play/Pause/Seek/Speed control.
            </li>
            <li>
              If Google Drive blocks direct streaming (files &gt;100 MB virus-scan gate or CORS),
              switch to <span className="font-medium text-white">Local File Sync</span> (both
              friends open the same downloaded file for instant 0-latency sync) or paste a direct{' '}
              <code className="rounded bg-zinc-900 px-1 py-0.5 text-amber-300">.mp4</code> /{' '}
              <code className="rounded bg-zinc-900 px-1 py-0.5 text-amber-300">.m3u8</code> URL.
            </li>
          </ul>
        </div>
      )}

      {activeTab === 'gdrive' && (
        <form onSubmit={handleDriveSubmit} className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Google Drive Share Link or File ID
            </label>
            <div className="relative">
              <Link2 className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={driveInput}
                onChange={(e) => {
                  setDriveInput(e.target.value);
                  setError(null);
                }}
                placeholder="https://drive.google.com/file/d/1A2B3C.../view?usp=sharing"
                className="w-full rounded-xl border border-white/10 bg-zinc-950/90 py-2.5 pr-3 pl-9 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none sm:text-sm"
              />
            </div>

            {liveDrivePreview && liveDrivePreview.ok && (
              <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/10 px-2.5 py-1.5 text-xs text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Extracted File ID:{' '}
                  <code className="font-mono text-emerald-200">{liveDrivePreview.fileId}</code>
                </span>
              </div>
            )}
          </div>

          {!compact && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-zinc-400">
                  Movie Title (optional)
                </label>
                <input
                  type="text"
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="e.g., Interstellar (1080p)"
                  className="w-full rounded-xl border border-white/10 bg-zinc-950/80 px-3 py-2 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none sm:text-xs"
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 self-end rounded-xl border border-white/10 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-300 transition hover:border-white/20">
                <input
                  type="checkbox"
                  checked={drivePreferEmbed}
                  onChange={(e) => setDrivePreferEmbed(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-amber-500"
                />
                <span>Use Drive Preview Embed (for &gt;100MB files)</span>
              </label>
            </div>
          )}

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
            >
              Load for Watch Party
            </button>
          </div>
        </form>
      )}

      {activeTab === 'direct' && (
        <form onSubmit={handleDirectSubmit} className="space-y-3">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-zinc-300">
              Direct Video Stream URL (.mp4, .webm, or .m3u8 HLS)
            </label>
            <input
              type="url"
              value={directInput}
              onChange={(e) => {
                setDirectInput(e.target.value);
                setError(null);
              }}
              placeholder="https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4"
              className="w-full rounded-xl border border-white/10 bg-zinc-950/90 px-3 py-2.5 text-base text-zinc-100 placeholder:text-zinc-600 focus:border-amber-500/60 focus:outline-none sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() =>
                setDirectInput(
                  'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
                )
              }
              className="text-xs text-amber-400/90 underline-offset-2 hover:text-amber-300 hover:underline"
            >
              Try sample MP4 (Big Buck Bunny)
            </button>

            <div className="flex items-center gap-2">
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl px-3.5 py-2 text-xs font-medium text-zinc-400 transition hover:bg-white/5 hover:text-zinc-200"
                >
                  Cancel
                </button>
              )}
              <button
                type="submit"
                className="rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
              >
                Load Stream
              </button>
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}
        </form>
      )}

      {activeTab === 'local' && (
        <div className="space-y-3">
          <p className="text-xs leading-relaxed text-zinc-400">
            Best for large movies (&gt;100 MB): both you and your friend choose the same video file
            from your computers. Video stays local (instant 4K playback, zero buffering) while
            Play/Pause/Seek stay synced in real time.
          </p>

          <input
            ref={fileInputRef}
            type="file"
            accept="video/*,.mkv,.mp4,.webm,.mov"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onLoadLocalFile(file);
                onClose?.();
              }
            }}
          />

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-white/15 bg-zinc-950/60 p-4">
            <div className="text-xs text-zinc-300">
              {currentMedia?.sourceType === 'local' && currentMedia.fileName ? (
                <>
                  <p className="font-medium text-zinc-100">{currentMedia.fileName}</p>
                  {currentMedia.fileSize ? (
                    <p className="text-zinc-500">{formatBytes(currentMedia.fileSize)}</p>
                  ) : null}
                </>
              ) : (
                <p className="text-zinc-400">Select an .mp4, .webm, or .mkv file from your device</p>
              )}
            </div>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-4 py-2 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Choose Video File</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
