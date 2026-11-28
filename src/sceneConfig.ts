import * as THREE from 'three';
import type { DoorConfig } from './types';
import type { BlockData } from './mono/blocks';
import { CONFIG } from './mono/config';

export const blockSize = CONFIG.blockSize;
export const playerRadius = CONFIG.playerRadius;
export const fixedStep = 1 / 60;
export const corridorWidth = 200;
export const corridorFloorY = 20;
export const corridorStartZ = 100;

export const doors: DoorConfig[] = [
  { id: 'notes', title: 'Notes', path: '/notes/', side: 'left', z: -160, accent: '#ffffff',
    graphics: 'notes' },
  { id: 'essays', title: 'Essays', path: '/essays/', side: 'right', z: -400, accent: '#ffffff',
    graphics: 'essays' },
  { id: 'chuan-zi', title: '击鼓传字', path: '/chuan-zi/', side: 'left', z: -640, accent: '#ffffff',
    graphics: 'chuan-zi', group: 'work' },
  { id: 'hockey', title: 'Hockey', path: '/hockey/', side: 'right', z: -880, accent: '#ffffff',
    graphics: 'hockey', group: 'work' },
  // old bilibili 由它自己仓库的 GitHub Pages 发布，主站只放这扇门。
  { id: 'old-bilibili', title: 'old bilibili', path: '/old-bilibili/', side: 'left', z: -1120, accent: '#ffffff',
    graphics: 'old-bilibili', group: 'work' },
];

export const corridorEndZ = Math.min(...doors.map((door) => door.z)) - 180;
export const spawn = new THREE.Vector3(0, 40.02, 40);

export function doorPosition(door: DoorConfig): THREE.Vector3 { return new THREE.Vector3(door.side === 'left' ? -80 : 80, 40.02, door.z); }

// 走廊左侧、Hockey 门的正对面立着一扇平时看不见的门，门后是暗路（见 src/world.ts）。
export const secretDoorPosition = new THREE.Vector3(-80, 40.02, -880);

export function corridorBlocks(): BlockData[] {
  const blocks: BlockData[] = [];
  for (let gz = Math.ceil((corridorEndZ + 20) / 40); gz <= Math.floor((corridorStartZ - 20) / 40); gz += 1) {
    for (let gx = -2; gx <= 2; gx += 1) blocks.push({ gx, gy: 0, gz, type: 'standard' });
  }
  // 每扇门的正对面、隔开一格浮着一块带尖刺的方块。门后的视线只往门那一侧伸，正对面的东西永远不会被视线切开。
  // Hockey 门的正对面是那扇看不见的门，那里空着。
  for (const door of doors) {
    if (door.z === secretDoorPosition.z) continue;
    const gx = door.side === 'left' ? 4 : -4, gz = Math.round(door.z / 40);
    blocks.push({ gx, gy: 0, gz, type: 'standard' }, { gx, gy: 1, gz, type: 'spike' });
  }
  return blocks;
}

