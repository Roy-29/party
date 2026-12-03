import { Check, Clapperboard, Copy, Film, LogOut, Users, Wifi, WifiOff } from 'lucide-react';
import { useState } from 'react';
import type { ConnectionStatus, Participant } from '../types/watchParty';

interface HeaderBarProps {
  roomId: string;
  participants: Participant[];
  currentClientId: string;
  connectionStatus: ConnectionStatus;
  onOpenMediaModal: () => void;
  onLeaveRoom: () => void;
}

export function HeaderBar({
  roomId,
  participants,
  currentClientId,
  connectionStatus,
  onOpenMediaModal,
  onLeaveRoom,
}: HeaderBarProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  const shareUrl = `${window.location.origin}${window.location.pathname}?room=${roomId}`;
  const connectedCount = participants.filter((p) => p.connected).length;

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback if clipboard blocked
      window.prompt('Copy this invite link for your friend:', shareUrl);
    }
  };

  return (
    <header className="flex flex-col gap-2 border-b border-white/10 bg-zinc-950/95 px-3 py-2.5 backdrop-blur-md sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-6 sm:py-3">
      {/* Top Row: Brand + Room Code + Mobile Quick Actions */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
            <Clapperboard className="h-4 w-4" />
          </div>
          <span className="hidden text-sm font-bold tracking-tight text-zinc-100 sm:inline sm:text-base">
            SyncStream <span className="text-amber-400">Drive</span>
          </span>

          <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-zinc-900 px-2 py-1 sm:gap-1.5 sm:px-2.5">
            <span className="hidden text-[11px] text-zinc-400 sm:inline">Room</span>
            <code className="font-mono text-xs font-semibold tracking-wider text-amber-300">
              {roomId}
            </code>
            <button
              type="button"
              onClick={handleCopyInvite}
              className="ml-0.5 inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15 active:scale-95"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3 w-3 text-emerald-400" />
                  <span className="text-emerald-300">Copied</span>
                </>
              ) : (
                <>
                  <Copy className="h-3 w-3" />
                  <span>Invite</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile-only compact action buttons */}
        <div className="flex items-center gap-1.5 sm:hidden">
          <button
            type="button"
            onClick={onOpenMediaModal}
            aria-label="Change video"
            className="flex h-8 items-center gap-1 rounded-xl border border-white/10 bg-zinc-900 px-2.5 text-xs font-medium text-zinc-200 active:scale-95"
          >
            <Film className="h-3.5 w-3.5 text-amber-400" />
            <span>Video</span>
          </button>
          <button
            type="button"
            onClick={onLeaveRoom}
            aria-label="Leave room"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-zinc-900 text-zinc-300 active:scale-95"
          >
            <LogOut className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Presence & Desktop Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
        {/* Presence Chips */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto rounded-xl border border-white/10 bg-zinc-900/90 px-2.5 py-1 text-xs sm:flex-none sm:gap-2 sm:px-3 sm:py-1.5">
          <Users className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <div className="flex items-center gap-1.5 sm:gap-2">
            {participants.map((p) => {
              const isMe = p.clientId === currentClientId;
              return (
                <span
                  key={p.clientId}
                  className="inline-flex max-w-[130px] shrink-0 items-center gap-1.5 rounded-full bg-zinc-800/90 px-2 py-0.5 text-[11px] text-zinc-200"
                >
                  <span
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      p.connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <span className="truncate">
                    {p.displayName}
                    {isMe ? ' (You)' : ''}
                  </span>
                </span>
              );
            })}
            {participants.length < 2 && (
              <span className="inline-flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500">
                <span className="h-2 w-2 rounded-full border border-zinc-600" />
                <span>Waiting ({connectedCount}/2)</span>
              </span>
            )}
          </div>
        </div>

        {/* Socket Status */}
        <div
          title={`WebSocket status: ${connectionStatus}`}
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${
            connectionStatus === 'connected'
              ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-300'
              : 'border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {connectionStatus === 'connected' ? (
            <Wifi className="h-3.5 w-3.5" />
          ) : (
            <WifiOff className="h-3.5 w-3.5" />
          )}
          <span className="hidden sm:inline">
            {connectionStatus === 'connected' ? 'Synced' : 'Reconnecting'}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenMediaModal}
          className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-300 sm:inline-flex"
        >
          <Film className="h-3.5 w-3.5 text-amber-400" />
          <span>Change Video</span>
        </button>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="hidden items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200 sm:inline-flex"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Leave</span>
        </button>
      </div>
    </header>
  );
}
