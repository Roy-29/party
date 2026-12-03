import type { FloatingReaction } from '../types/watchParty';

interface FloatingReactionsProps {
  reactions: FloatingReaction[];
}

export function FloatingReactions({ reactions }: FloatingReactionsProps) {
  if (reactions.length === 0) return null;

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {reactions.map((item) => (
        <div
          key={item.id}
          style={{
            left: `${item.xPercent}%`,
            bottom: '16%',
            ['--drift-x' as string]: `${item.driftX}px`,
          }}
          className="animate-float-reaction absolute flex flex-col items-center select-none"
        >
          <span className="text-3xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)] sm:text-4xl">
            {item.emoji}
          </span>
          <span className="mt-0.5 rounded-full bg-zinc-950/75 px-2 py-0.5 text-[10px] font-medium text-zinc-200 backdrop-blur-sm">
            {item.senderName}
          </span>
        </div>
      ))}
    </div>
  );
}
