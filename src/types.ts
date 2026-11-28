import type { GardenContent, GardenEntry } from './presence-rules';

export type ViewMode = 'game' | 'list';

export type DoorSide = 'left' | 'right';
export type DoorGraphicId = 'notes' | 'essays' | 'chuan-zi' | 'hockey' | 'old-bilibili';

export interface DoorGraphics {
  symbol: string;
  // 图形最长边缩放到的世界单位长度，默认 38。
  extent?: number;
}

export interface DoorConfig {
  id: string;
  title: string;
  path: string;
  side: DoorSide;
  z: number;
  accent: string;
  graphics: DoorGraphicId;
  group?: 'work';
  appearance?: 'open' | 'completed' | 'exit';
}

export interface NavigationNode {
  id: string;
  x: number;
  z: number;
  jumpTo?: string;
  blocked?: boolean;
}

export interface AvatarState {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  updatedAt: number;
}

export interface PresenceMessage {
  type: 'state' | 'join' | 'leave' | 'snapshot' | 'speech' | 'garden' | 'garden-closed' | 'guestbook-entry';
  id?: string;
  avatar?: Omit<AvatarState, 'updatedAt'>;
  avatars?: Array<Omit<AvatarState, 'updatedAt'>>;
  text?: string;
  durationMs?: number;
  features?: string[];
  content?: GardenContent;
  guestbook?: GardenEntry[];
  entry?: GardenEntry;
}

// 服务器关于秘密花园的回复：拿到里面的东西、没有走进来所以拿不到、留言本里多了一条。
export type GardenEvent = { kind: 'open'; content: GardenContent; guestbook: GardenEntry[] } | { kind: 'closed' } | { kind: 'entry'; entry: GardenEntry };

