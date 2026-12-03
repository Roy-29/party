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
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-zinc-950/90 px-4 py-3 backdrop-blur-md sm:px-6">
      {/* Brand + Room Code */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30">
            <Clapperboard className="h-4 w-4" />
          </div>
          <span className="text-sm font-bold tracking-tight text-zinc-100 sm:text-base">
            SyncStream <span className="text-amber-400">Drive</span>
          </span>
        </div>

        <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-2.5 py-1">
          <span className="text-[11px] text-zinc-400">Room</span>
          <code className="font-mono text-xs font-semibold tracking-wider text-amber-300">
            {roomId}
          </code>
          <button
            type="button"
            onClick={handleCopyInvite}
            className="ml-1 inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-0.5 text-[11px] font-medium text-zinc-200 transition hover:bg-white/15"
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

      {/* Live 2-Person Presence & Actions */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-3">
        {/* Presence Chips */}
        <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-zinc-900/90 px-3 py-1.5 text-xs">
          <Users className="h-3.5 w-3.5 text-zinc-400" />
          <div className="flex items-center gap-2">
            {participants.map((p) => {
              const isMe = p.clientId === currentClientId;
              return (
                <span
                  key={p.clientId}
                  className="inline-flex items-center gap-1.5 rounded-full bg-zinc-800/90 px-2 py-0.5 text-[11px] text-zinc-200"
                >
                  <span
                    className={`h-2 w-2 rounded-full ${
                      p.connected ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'
                    }`}
                  />
                  <span>
                    {p.displayName}
                    {isMe ? ' (You)' : ''}
                  </span>
                </span>
              );
            })}
            {participants.length < 2 && (
              <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                <span className="h-2 w-2 rounded-full border border-zinc-600" />
                <span>Waiting for friend ({connectedCount}/2)</span>
              </span>
            )}
          </div>
        </div>

        {/* Socket Status */}
        <div
          title={`WebSocket status: ${connectionStatus}`}
          className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-medium ${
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
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 transition hover:border-amber-500/40 hover:text-amber-300"
        >
          <Film className="h-3.5 w-3.5 text-amber-400" />
          <span>Change Video</span>
        </button>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-300 transition hover:border-rose-500/40 hover:bg-rose-500/10 hover:text-rose-200"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Leave</span>
        </button>
      </div>
    </header>
  );
}
