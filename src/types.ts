export type ViewMode = 'game' | 'list';

export type DoorSide = 'left' | 'right';
export type DoorGraphicId = 'notes' | 'essays' | 'chuan-zi' | 'hockey' | 'old-bilibili';

export interface DoorGraphics {
  // 门后那张纸上的页面标题；门上不再写名称。
  title?: string;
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
  type: 'state' | 'join' | 'leave' | 'snapshot' | 'speech';
  id?: string;
  avatar?: Omit<AvatarState, 'updatedAt'>;
  avatars?: Array<Omit<AvatarState, 'updatedAt'>>;
  text?: string;
  durationMs?: number;
}

