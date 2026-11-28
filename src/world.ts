import * as THREE from 'three';
import type { BlockData } from './mono/blocks';
import { corridorBlocks, corridorEndZ, corridorStartZ, spawn } from './sceneConfig';

// 走廊以外的区域。每个区域离走廊和其他区域都很远，互相看不见，只能经由门或者掉下去到达。
// 坐标为方块格，世界坐标是格坐标乘 40；规则见 docs/adr/0007-explorable-world.md。
const standard = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'standard' });
const spike = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'spike' });
function slab(x0: number, x1: number, gy: number, z0: number, z1: number, skip: (gx: number, gz: number) => boolean = () => false): BlockData[] {
  const blocks: BlockData[] = [];
  for (let gx = x0; gx <= x1; gx += 1) for (let gz = z0; gz <= z1; gz += 1) if (!skip(gx, gz)) blocks.push(standard(gx, gy, gz));
  return blocks;
}
// 球体站在某一格顶面时球心的位置；格坐标可以取半格，表示站在两格之间。
export const standing = (gx: number, gy: number, gz: number): THREE.Vector3 => new THREE.Vector3(gx * 40, gy * 40 + 40.02, gz * 40);

// 塔区：走廊起点后方正下方 50 格处的广场，广场上立着一座塔。从走廊起点向后跳下去就到这里。
// 台阶绕着塔身转两圈升到塔顶，转到塔背面时要旋转镜头才看得见。
const plazaLevel = -50;
const towerCenter = { gx: 0, gz: 12 };
const towerHeight = 14;
const plazaBlocks = slab(-5, 5, plazaLevel, 3, 17);
const coreBlocks = Array.from({ length: towerHeight }, (_, index) => slab(-1, 1, plazaLevel + 1 + index, 11, 13)).flat();
// 塔身外一圈 16 格，从离默认镜头最近的角开始，先经过朝向镜头的一面。
const ring: readonly [number, number][] = [[2, 2], [1, 2], [0, 2], [-1, 2], [-2, 2], [-2, 1], [-2, 0], [-2, -1],
  [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [2, -1], [2, 0], [2, 1]];
// 每一圈 16 格的高度（相对广场），0 表示这一格没有台阶。
const lapHeights = [
  [1, 1, 2, 2, 3, 0, 4, 4, 5, 0, 5, 6, 6, 0, 7, 7],
  [8, 0, 0, 8, 9, 9, 9, 0, 10, 0, 0, 11, 11, 0, 12, 13],
];
const stepBlocks = lapHeights.flatMap((heights) => heights.flatMap((height, index) => height
  ? [standard(towerCenter.gx + ring[index][0], plazaLevel + height, towerCenter.gz + ring[index][1])] : []));
const towerBlocks: BlockData[] = [
  ...plazaBlocks, ...coreBlocks, ...stepBlocks,
  // 第一圈末尾向外伸出的平台，旗子立在它的正中。
  standard(3, plazaLevel + 7, 12), standard(3, plazaLevel + 7, 13),
  // 第二圈台阶上的尖刺，要跳过去。
  spike(-2, plazaLevel + 10, 13),
];
export const towerArrival = standing(0, plazaLevel, 4);
const towerTop = plazaLevel + towerHeight;

// 合作区：一条沿中轴排开的长岛。闸墙挡在两个院子之间，断桥只在有球踩着踏板时出现，一个人过不去。
const coopX = -80;
const coopBlocks: BlockData[] = [
  ...slab(coopX - 2, coopX + 2, 0, 0, 4),
  ...slab(coopX, coopX, 0, -4, -1),
  ...slab(coopX - 3, coopX + 3, 0, -18, -5),
  ...slab(coopX - 3, coopX + 3, 0, -28, -24),
  ...slab(coopX, coopX, 0, -32, -29),
  ...slab(coopX - 2, coopX + 2, 0, -37, -33),
];
export const coopArrival = standing(coopX, 0, 3);
// 机关：plates 里任意一块踏板上有球时算作踩住。wall 平时立着、踩住时撤掉；bridge 平时没有、踩住时出现。
export interface Mechanism { kind: 'wall' | 'bridge'; plates: readonly THREE.Vector3[]; blocks: readonly BlockData[] }
export const mechanisms: readonly Mechanism[] = [
  // 闸墙里侧的院子进深八格，踏板离墙五格，从默认镜头看不会被墙挡住。
  { kind: 'wall', plates: [standing(coopX, 0, -7), standing(coopX - 2, 0, -15)],
    blocks: [1, 2, 3].flatMap((gy) => slab(coopX - 6, coopX + 6, gy, -10, -10)) },
  { kind: 'bridge', plates: [standing(coopX + 2, 0, -15), standing(coopX, 0, -26)], blocks: slab(coopX - 1, coopX + 1, 0, -23, -19) },
];

// 钥匙门在走廊尽头。门后是井房：一块中间有洞的平台。
export const lockedDoor = new THREE.Vector3(0, spawn.y, corridorEndZ + 20);
const wellBlocks = slab(58, 63, 0, -3, 2, (gx, gz) => (gx === 60 || gx === 61) && (gz === -1 || gz === 0));
export const wellArrival = standing(63, 0, -0.5);
export const wellCenter = new THREE.Vector3(60.5 * 40, 0, -0.5 * 40);

// 秘密花园在井的正下方。地面和坐台参与物理和寻路，由花园自己的画面绘制；围墙只参与物理。
export const gardenLevel = -40;
export const gardenFloor: readonly BlockData[] = slab(56, 65, gardenLevel, -5, 4);
export const gardenWalls: readonly BlockData[] = [1, 2, 3, 4].flatMap((height) =>
  slab(55, 66, gardenLevel + height, -6, 5, (gx, gz) => gx > 55 && gx < 66 && gz > -6 && gz < 5));
// 窗边的坐台和墙角的花盆：一格高的方块，球可以跳上去。
export const gardenSeat: readonly BlockData[] = [...slab(56, 56, gardenLevel + 1, -3, 1), standard(56, gardenLevel + 1, -5)];
export const gardenArrival = new THREE.Vector3(wellCenter.x, gardenLevel * 40 + 40.02, wellCenter.z);
export const gardenBounds = new THREE.Box3(
  new THREE.Vector3(56 * 40 - 20, gardenLevel * 40 + 20, -5 * 40 - 20), new THREE.Vector3(65 * 40 + 20, gardenLevel * 40 + 240, 4 * 40 + 20));

// 检查点的旗子立在平台正中，底座的方框四周留有空地。
export const checkpoints: readonly THREE.Vector3[] = [
  standing(2.5, plazaLevel + 7, 12.5), standing(0, towerTop, 12), standing(coopX, 0, -35),
];

// 同一页面内的门：球走到门前就被送到另一处。symbol 为空时门上方是原游戏的出口图案。
export interface Passage { position: THREE.Vector3; angle: number; target: THREE.Vector3; symbol?: 'pair'; garden?: boolean }
export const passages: readonly Passage[] = [
  // 广场上的两扇门立在掉下来的那一侧，不会被塔挡住。
  { position: standing(4, plazaLevel, 3), angle: 0, target: spawn.clone() },
  { position: standing(-4, plazaLevel, 3), angle: 0, target: coopArrival, symbol: 'pair' },
  { position: standing(-1, towerTop, 12), angle: Math.PI / 2, target: spawn.clone() },
  { position: standing(coopX - 2, 0, 2), angle: Math.PI / 2, target: towerArrival },
  { position: standing(coopX - 2, 0, -35), angle: Math.PI / 2, target: spawn.clone() },
  { position: standing(58, 0, 1), angle: Math.PI / 2, target: standing(0, 0, -30) },
  { position: standing(64, gardenLevel, -5), angle: 0, target: spawn.clone(), garden: true },
];

// 区域：球站在哪个区域里，重来时就回到那个区域的入口；区域所在的一柱空间一直算到它的地面以下才算掉出世界。
interface Zone { min: THREE.Vector3; max: THREE.Vector3; entry: THREE.Vector3 }
const zone = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, entry: THREE.Vector3): Zone => ({
  min: new THREE.Vector3(x0 * 40 - 20, y0 * 40 - 20, z0 * 40 - 20), max: new THREE.Vector3(x1 * 40 + 20, y1 * 40 + 60, z1 * 40 + 20), entry });
const zones: readonly Zone[] = [
  { min: new THREE.Vector3(-100, 0, corridorEndZ), max: new THREE.Vector3(100, 200, corridorStartZ), entry: spawn },
  zone(-5, 5, plazaLevel, towerTop + 4, 3, 17, towerArrival),
  zone(coopX - 6, coopX + 6, 0, 5, -37, 4, coopArrival),
  zone(58, 63, 0, 5, -3, 2, wellArrival),
  zone(55, 66, gardenLevel, gardenLevel + 8, -6, 5, gardenArrival),
];
export function zoneEntry(position: THREE.Vector3): THREE.Vector3 | undefined {
  return zones.find(({ min, max }) => position.x >= min.x && position.x <= max.x && position.y >= min.y && position.y <= max.y
    && position.z >= min.z && position.z <= max.z)?.entry;
}
export function fallLimit(position: THREE.Vector3): number {
  const floors = zones.filter(({ min, max }) => position.x >= min.x - 60 && position.x <= max.x + 60 && position.z >= min.z - 60 && position.z <= max.z + 60)
    .map(({ min }) => min.y);
  return Math.min(spawn.y, ...floors) - 300;
}
export const inGarden = (position: THREE.Vector3): boolean =>
  Math.abs(position.x - wellCenter.x) < 260 && Math.abs(position.z - wellCenter.z) < 260 && position.y < gardenLevel * 40 + 400;

export const monoBlocks: readonly BlockData[] = [...corridorBlocks(), ...towerBlocks, ...coopBlocks, ...wellBlocks];
export const walkableBlocks: readonly BlockData[] = [...monoBlocks, ...gardenFloor, ...gardenSeat];
export const solidBlocks: readonly BlockData[] = [...walkableBlocks, ...gardenWalls];
