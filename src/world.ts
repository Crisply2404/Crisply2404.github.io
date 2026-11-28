import * as THREE from 'three';
import type { BlockData } from './mono/blocks';
import { corridorBlocks, corridorEndZ, spawn } from './sceneConfig';

// 走廊以外的区域。坐标为方块格，世界坐标是格坐标乘 40；规则见 docs/adr/0007-explorable-world.md。
const standard = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'standard' });
const spike = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'spike' });
function slab(x0: number, x1: number, gy: number, z0: number, z1: number, skip: (gx: number, gz: number) => boolean = () => false): BlockData[] {
  const blocks: BlockData[] = [];
  for (let gx = x0; gx <= x1; gx += 1) for (let gz = z0; gz <= z1; gz += 1) if (!skip(gx, gz)) blocks.push(standard(gx, gy, gz));
  return blocks;
}
// 球体站在某一格顶面时球心的位置。
export const standing = (gx: number, gy: number, gz: number): THREE.Vector3 => new THREE.Vector3(gx * 40, gy * 40 + 40.02, gz * 40);

// 跑酷区：从走廊左侧 gz = -10 出发，沿走廊外侧向远处升高，终点是高处的平台。
const parkourBlocks: BlockData[] = [
  standard(-4, 0, -10), standard(-6, 0, -10),
  ...slab(-9, -8, 1, -11, -10),
  ...slab(-9, -9, 1, -18, -12),
  spike(-9, 2, -13), spike(-9, 2, -15), spike(-9, 2, -16),
  standard(-11, 2, -18), standard(-13, 3, -18),
  ...slab(-16, -15, 4, -19, -18),
  standard(-16, 4, -22), standard(-16, 5, -25),
  ...slab(-17, -15, 5, -31, -27),
  spike(-17, 6, -28), spike(-16, 6, -28), spike(-16, 6, -30), spike(-15, 6, -30),
  standard(-16, 6, -33), standard(-16, 7, -35),
  ...slab(-18, -15, 8, -40, -37),
];
export const checkpoints: readonly THREE.Vector3[] = [standing(-9, 1, -11), standing(-16, 4, -19), standing(-17, 8, -39)];

// 合作区：走廊左侧 gz = -21 的院子。闸墙把院子分成两半，两侧各有一块踏板，有球踩着踏板时闸墙打开。
const coopBlocks: BlockData[] = [
  ...slab(-4, -3, 0, -21, -21),
  ...slab(-11, -5, 0, -23, -19),
  ...slab(-13, -12, 0, -21, -21),
  ...slab(-17, -14, 0, -23, -20),
];
export const gateBlocks: readonly BlockData[] = [1, 2, 3].flatMap((gy) => slab(-8, -8, gy, -23, -19));
export const plates: readonly THREE.Vector3[] = [standing(-6, 0, -21), standing(-10, 0, -21)];

// 钥匙门在走廊尽头。门后是井房：一块中间有洞的平台，离走廊很远，只能经由钥匙门到达。
export const lockedDoor = new THREE.Vector3(0, spawn.y, corridorEndZ + 20);
const wellBlocks = slab(58, 63, 0, -3, 2, (gx, gz) => (gx === 60 || gx === 61) && (gz === -1 || gz === 0));
export const wellArrival = standing(63, 0, -0.5);
export const wellCenter = new THREE.Vector3(60.5 * 40, 0, -0.5 * 40);

// 秘密花园在井的正下方。地面参与物理和寻路，由花园自己的画面绘制；围墙只参与物理。
export const gardenLevel = -40;
export const gardenFloor: readonly BlockData[] = slab(56, 65, gardenLevel, -5, 4);
export const gardenWalls: readonly BlockData[] = [1, 2, 3, 4].flatMap((height) =>
  slab(55, 66, gardenLevel + height, -6, 5, (gx, gz) => gx > 55 && gx < 66 && gz > -6 && gz < 5));
// 窗边的坐台：一排一格高的方块，球可以跳上去。
export const gardenSeat: readonly BlockData[] = slab(56, 56, gardenLevel + 1, -3, 1);
export const gardenArrival =new THREE.Vector3(wellCenter.x, gardenLevel * 40 + 40.02, wellCenter.z);
export const gardenBounds = new THREE.Box3(
  new THREE.Vector3(56 * 40 - 20, gardenLevel * 40 + 20, -5 * 40 - 20), new THREE.Vector3(65 * 40 + 20, gardenLevel * 40 + 240, 4 * 40 + 20));

// 同一页面内的门：球走到门前就被送到另一处。
export interface Passage { id: string; position: THREE.Vector3; angle: number; target: THREE.Vector3; garden?: boolean }
export const passages: readonly Passage[] = [
  { id: 'parkour-exit', position: standing(-18, 8, -38), angle: Math.PI / 2, target: standing(0, 0, -6) },
  { id: 'well-exit', position: standing(58, 0, 1), angle: Math.PI / 2, target: standing(0, 0, -30) },
  { id: 'garden-exit', position: standing(64, gardenLevel, -5), angle: 0, target: spawn.clone(), garden: true },
];

export const monoBlocks: readonly BlockData[] = [...corridorBlocks(), ...parkourBlocks, ...coopBlocks, ...wellBlocks];
export const walkableBlocks: readonly BlockData[] = [...monoBlocks, ...gardenFloor, ...gardenSeat];
export const solidBlocks: readonly BlockData[] = [...walkableBlocks, ...gardenWalls];

// 掉出世界的高度：井和花园所在的一柱空间一直通到花园地面以下，其余地方是走廊以下 300。
export function fallLimit(position: THREE.Vector3): number {
  const inWell = Math.abs(position.x - wellCenter.x) < 260 && Math.abs(position.z - wellCenter.z) < 260;
  return inWell ? gardenLevel * 40 - 300 : spawn.y - 300;
}

export const inGarden = (position: THREE.Vector3): boolean =>
  Math.abs(position.x - wellCenter.x) < 260 && Math.abs(position.z - wellCenter.z) < 260 && position.y < gardenLevel * 40 + 400;
