export type ParticipantRole = 'host' | 'guest';

export interface Participant {
  clientId: string;
  socketId: string;
  displayName: string;
  role: ParticipantRole;
  connected: boolean;
  joinedAt: number;
  disconnectedAt: number | null;
}

export type MediaSourceType = 'gdrive' | 'direct' | 'local';
export type PlaybackMode = 'video' | 'embed';

export interface MediaSourceState {
  sourceType: MediaSourceType;
  playbackMode: PlaybackMode;
  rawUrl?: string;
  fileId?: string;
  streamUrl?: string;
  embedUrl?: string;
  title?: string;
  fileName?: string;
  fileSize?: number;
  updatedBy: string;
  updatedAt: number;
}

export interface PlaybackState {
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  updatedAt: number;
}

export interface ChatMessage {
  id: string;
  senderClientId?: string;
  senderName: string;
  senderRole: ParticipantRole | 'system';
  text: string;
  timestamp: number;
}

export interface RoomStateSnapshot {
  roomId: string;
  createdAt: number;
  participants: Participant[];
  media: MediaSourceState | null;
  playback: PlaybackState;
  messages: ChatMessage[];
}

export interface RoomActionAck {
  ok: boolean;
  error?: string;
  roomId?: string;
  role?: ParticipantRole;
  roomState?: RoomStateSnapshot;
}

export type QuickReactionEmoji = '😂' | '😱' | '🔥' | '❤️' | '👏';

export const QUICK_REACTIONS: QuickReactionEmoji[] = ['😂', '😱', '🔥', '❤️', '👏'];

export interface FloatingReaction {
  id: string;
  emoji: string;
  senderName: string;
  xPercent: number;
  driftX: number;
}

export interface StatusToast {
  id: string;
  message: string;
  tone: 'info' | 'sync' | 'warning' | 'error';
  createdAt: number;
}

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected' | 'error';
