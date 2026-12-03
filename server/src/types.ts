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

export interface CreateRoomPayload {
  displayName: string;
  clientId: string;
}

export interface JoinRoomPayload {
  roomId: string;
  displayName: string;
  clientId: string;
}

export interface RestoreRoomPayload {
  roomId: string;
  displayName: string;
  clientId: string;
  media?: MediaSourceState | null;
  playback?: PlaybackState | null;
}

export interface RoomActionAck {
  ok: boolean;
  error?: string;
  roomId?: string;
  role?: ParticipantRole;
  roomState?: RoomStateSnapshot;
}

export interface SetMediaPayload {
  roomId: string;
  media: Omit<MediaSourceState, 'updatedBy' | 'updatedAt'>;
}

export interface PlaybackEventPayload {
  roomId: string;
  currentTime: number;
  playbackRate?: number;
}

export interface SyncReportPayload {
  roomId: string;
  isPlaying: boolean;
  currentTime: number;
  playbackRate: number;
  targetSocketId?: string;
  isHeartbeat?: boolean;
}

export interface ChatMessagePayload {
  roomId: string;
  text: string;
}

export interface ReactionPayload {
  roomId: string;
  emoji: string;
}
