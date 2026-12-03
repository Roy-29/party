import { MessageSquare, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { QUICK_REACTIONS, type ChatMessage } from '../types/watchParty';
import { formatClockTime } from '../utils/timeFormat';

interface ChatPanelProps {
  messages: ChatMessage[];
  currentUserName: string;
  currentClientId: string;
  disabled: boolean;
  onSendMessage: (text: string) => void;
  onSendReaction: (emoji: string) => void;
}

export function ChatPanel({
  messages,
  currentUserName,
  currentClientId,
  disabled,
  onSendMessage,
  onSendReaction,
}: ChatPanelProps) {
  const [draft, setDraft] = useState('');
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim() || disabled) return;
    onSendMessage(draft);
    setDraft('');
  };

  return (
    <aside className="flex h-full min-h-[340px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-zinc-900/75 backdrop-blur-md lg:min-h-0">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2">
          <MessageSquare className="h-4 w-4 text-amber-400" />
          <h2 className="text-sm font-semibold text-zinc-100">Watch Party Chat</h2>
        </div>
        <span className="text-[11px] text-zinc-500">Live</span>
      </div>

      {/* Quick Reactions Strip */}
      <div className="flex items-center gap-2 border-b border-white/10 bg-zinc-950/50 px-3 py-2">
        <span className="hidden text-[11px] font-medium text-zinc-500 sm:inline">React:</span>
        <div className="flex flex-1 items-center justify-between gap-1 sm:justify-end">
          {QUICK_REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              disabled={disabled}
              onClick={() => onSendReaction(emoji)}
              title={`Send ${emoji} reaction`}
              className="flex h-9 flex-1 items-center justify-center rounded-lg border border-transparent bg-zinc-900/80 text-base transition hover:scale-110 hover:border-white/15 hover:bg-zinc-800 active:scale-95 disabled:opacity-40 sm:h-8 sm:w-9 sm:flex-none"
            >
              {emoji}
            </button>
          ))}
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 space-y-2.5 overflow-y-auto px-3.5 py-3">
        {messages.map((msg) => {
          if (msg.senderRole === 'system') {
            return (
              <div
                key={msg.id}
                className="rounded-xl bg-zinc-950/60 px-3 py-1.5 text-center text-[11px] text-zinc-400"
              >
                <span>{msg.text}</span>
                <span className="ml-1.5 font-mono text-[10px] text-zinc-600">
                  {formatClockTime(msg.timestamp)}
                </span>
              </div>
            );
          }

          const isSelf = msg.senderClientId
            ? msg.senderClientId === currentClientId
            : msg.senderName === currentUserName;
          return (
            <div
              key={msg.id}
              className={`flex flex-col ${isSelf ? 'items-end' : 'items-start'}`}
            >
              <div className="mb-1 flex items-center gap-1.5 px-1">
                <span className="text-[11px] font-medium text-zinc-300">
                  {isSelf ? 'You' : msg.senderName}
                </span>
                <span
                  className={`rounded px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wider ${
                    msg.senderRole === 'host'
                      ? 'bg-amber-500/15 text-amber-300'
                      : 'bg-sky-500/15 text-sky-300'
                  }`}
                >
                  {msg.senderRole}
                </span>
                <span className="font-mono text-[10px] text-zinc-600">
                  {formatClockTime(msg.timestamp)}
                </span>
              </div>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words sm:text-[13px] ${
                  isSelf
                    ? 'rounded-tr-sm bg-amber-500/90 font-medium text-zinc-950'
                    : 'rounded-tl-sm border border-white/10 bg-zinc-800/80 text-zinc-100'
                }`}
              >
                {msg.text}
              </div>
            </div>
          );
        })}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 border-t border-white/10 bg-zinc-950/60 p-2.5"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          disabled={disabled}
          maxLength={1000}
          placeholder={disabled ? 'Reconnecting to chat...' : 'Message your friend...'}
          className="flex-1 rounded-xl border border-white/10 bg-zinc-900 px-3 py-2 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-amber-500/60 focus:outline-none sm:text-sm"
        />
        <button
          type="submit"
          disabled={disabled || !draft.trim()}
          aria-label="Send message"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-zinc-950 transition hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </aside>
  );
}
