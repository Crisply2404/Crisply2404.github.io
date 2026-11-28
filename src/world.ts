import * as THREE from 'three';
import type { BlockData } from './mono/blocks';
import type { DoorConfig } from './types';
import { corridorBlocks, corridorEndZ, corridorStartZ, doorPosition, doors, secretDoorPosition, spawn } from './sceneConfig';

// 走廊以外的世界。规则见 docs/adr/0007-explorable-world.md 和 docs/adr/0008-doors-and-line-of-sight.md。
// 坐标为方块格，世界坐标是格坐标乘 40。每个房间有自己的一片坐标，互相离得很远；
// 门把两个房间接在一起：同一扇门在两个房间里各有一个位置，球穿过门时被平移到另一个房间。
const standard = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'standard' });
const spike = (gx: number, gy: number, gz: number): BlockData => ({ gx, gy, gz, type: 'spike' });
function slab(x0: number, x1: number, gy: number, z0: number, z1: number, skip: (gx: number, gz: number) => boolean = () => false): BlockData[] {
  const blocks: BlockData[] = [];
  for (let gx = x0; gx <= x1; gx += 1) for (let gz = z0; gz <= z1; gz += 1) if (!skip(gx, gz)) blocks.push(standard(gx, gy, gz));
  return blocks;
}
// 球体站在某一格顶面时球心的位置；格坐标可以取半格，表示站在两格之间。
export const standing = (gx: number, gy: number, gz: number): THREE.Vector3 => new THREE.Vector3(gx * 40, gy * 40 + 40.02, gz * 40);

// 塔区：走廊起点后方正下方 50 格处的广场。从走廊起点向后跳下去就到这里。广场西边是跑酷路线，
// 一路往西、往北、往上，最后绕着一根柱子转两圈到柱顶；柱顶浮着钥匙门的钥匙。
// 路线离走廊很远，从走廊跳下来最多到得了第一块台子，后面只能一步步跳上去。它和走廊同属室外。
const plazaLevel = -50;
const P = plazaLevel;
export const towerArrival = standing(0, P, 5);
const plazaBlocks = slab(-5, 5, P, 3, 17);

// parkourRoute 是一步步要到达的站脚点，按顺序排列；单元测试用真实物理检查每一步都跳得过去。
const parkourBlocks: BlockData[] = [];
export const parkourRoute: THREE.Vector3[] = [standing(-3, P, 10)];
const add = (...blocks: BlockData[]): void => { parkourBlocks.push(...blocks); };
const stop = (gx: number, h: number, gz: number): void => { parkourRoute.push(standing(gx, P + h, gz)); };

// 第一段：越来越宽的空隙，最后两步还要往上跳。
add(...slab(-8, -7, P, 9, 11)); stop(-7, 0, 10);
add(standard(-11, P, 10)); stop(-11, 0, 10);
add(standard(-15, P, 10)); stop(-15, 0, 10);
add(standard(-17, P + 1, 10)); stop(-17, 1, 10);
add(standard(-20, P + 2, 10)); stop(-20, 2, 10);
add(...slab(-24, -22, P + 2, 9, 11)); stop(-22, 2, 10);

// 第二段：一格宽的窄道上立着尖刺，尖刺之间只留一格站脚，站上去就得马上再跳。
add(...slab(-35, -25, P + 2, 10, 10));
add(spike(-27, P + 3, 10), spike(-28, P + 3, 10), spike(-30, P + 3, 10), spike(-32, P + 3, 10), spike(-33, P + 3, 10));
stop(-26, 2, 10); stop(-29, 2, 10); stop(-31, 2, 10); stop(-34, 2, 10); stop(-35, 2, 10);
add(...slab(-38, -36, P + 2, 9, 11)); stop(-37, 2, 10);

// 第三段：往北斜着往上跳的单格台子，每一跳都隔着两格。
add(standard(-37, P + 3, 6)); stop(-37, 3, 6);
add(standard(-40, P + 3, 3)); stop(-40, 3, 3);
add(standard(-41, P + 4, 0)); stop(-41, 4, 0);
add(...slab(-42, -40, P + 5, -4, -3)); stop(-41, 5, -3);

// 第四段：绕着 3×3 的柱子转两圈。柱子外面一圈 16 格，台子每隔三格一个，每一个比上一个高一层，
// 从东南角开始先走朝着镜头的南面；转到柱子背面时要旋转镜头才看得见。
const pillar = { gx: -45, gz: -7 };
const ring: readonly [number, number][] = [[2, 2], [1, 2], [0, 2], [-1, 2], [-2, 2], [-2, 1], [-2, 0], [-2, -1],
  [-2, -2], [-1, -2], [0, -2], [1, -2], [2, -2], [2, -1], [2, 0], [2, 1]];
const summitLevel = 18;
add(...Array.from({ length: summitLevel - 5 }, (_, index) => slab(pillar.gx - 1, pillar.gx + 1, P + 6 + index, pillar.gz - 1, pillar.gz + 1)).flat());
// 转完第一圈停在南面正中：这一格往外加宽成 2×2 的台子，立一面旗子。
const ringRest = 6;
for (let step = 0; step < summitLevel - 6; step += 1) {
  const [dx, dz] = ring[(step * 3) % ring.length];
  const [gx, gz] = [pillar.gx + dx, pillar.gz + dz];
  if (step === ringRest) {
    add(...slab(gx, gx + 1, P + 6 + step, gz, gz + 1));
    stop(gx + 0.5, 6 + step, gz + 0.5);
  } else {
    add(standard(gx, P + 6 + step, gz));
    stop(gx, 6 + step, gz);
  }
}
const ringRestCell = ring[(ringRest * 3) % ring.length];
const ringCheckpoint = standing(pillar.gx + ringRestCell[0] + 0.5, P + 6 + ringRest, pillar.gz + ringRestCell[1] + 0.5);
// 柱顶：3×3 的平台，钥匙浮在正中。
stop(pillar.gx + 1, summitLevel, pillar.gz + 1);
export const summit = standing(pillar.gx, P + summitLevel, pillar.gz);
export const onSummit = (position: THREE.Vector3): boolean => Math.abs(position.y - summit.y) < 4
  && Math.abs(position.x - summit.x) < 62 && Math.abs(position.z - summit.z) < 62;
const towerBlocks = [...plazaBlocks, ...parkourBlocks];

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
// 机关：plates 里任意一块踏板上有球时算作踩住。wall 平时立着、踩住时撤掉；bridge 平时没有、踩住时出现。
export interface Mechanism { kind: 'wall' | 'bridge'; plates: readonly THREE.Vector3[]; blocks: readonly BlockData[] }
export const mechanisms: readonly Mechanism[] = [
  // 闸墙里侧的院子进深八格，踏板离墙五格，从默认镜头看不会被墙挡住。
  { kind: 'wall', plates: [standing(coopX, 0, -7), standing(coopX - 2, 0, -15)],
    blocks: [1, 2, 3].flatMap((gy) => slab(coopX - 6, coopX + 6, gy, -10, -10)) },
  { kind: 'bridge', plates: [standing(coopX + 2, 0, -15), standing(coopX, 0, -26)], blocks: slab(coopX - 1, coopX + 1, 0, -23, -19) },
];

// 井房：一块中间有洞的平台，钥匙门的另一侧。
// 洞离门三格远，进门以后先有一段平地。
const wellBlocks = slab(57, 63, 0, -6, 2, (gx, gz) => gx >= 59 && gx <= 61 && gz >= -4 && gz <= -2);
export const wellCenter = new THREE.Vector3(60 * 40, 0, -3 * 40);

// 秘密花园在井的正下方。地面和坐台参与物理和寻路，由花园自己的画面绘制；围墙只参与物理。
// 北墙上有一个两格宽的门洞，走出去就掉进天空。
export const gardenLevel = -40;
export const gardenFloor: readonly BlockData[] = slab(56, 65, gardenLevel, -5, 4);
export const gardenDoor = { from: 63, to: 64 };
export const gardenWalls: readonly BlockData[] = [1, 2, 3, 4].flatMap((height) => slab(55, 66, gardenLevel + height, -6, 5,
  (gx, gz) => (gx > 55 && gx < 66 && gz > -6 && gz < 5) || (height < 4 && gz === -6 && gx >= gardenDoor.from && gx <= gardenDoor.to)));
// 窗边的坐台和墙角的花盆：一格高的方块，球可以跳上去。
export const gardenSeat: readonly BlockData[] = [...slab(56, 56, gardenLevel + 1, -3, 1), standard(56, gardenLevel + 1, -5)];
export const gardenArrival = new THREE.Vector3(wellCenter.x, gardenLevel * 40 + 40.02, wellCenter.z);
export const gardenBounds = new THREE.Box3(
  new THREE.Vector3(56 * 40 - 20, gardenLevel * 40 + 20, -5 * 40 - 20), new THREE.Vector3(65 * 40 + 20, gardenLevel * 40 + 240, 4 * 40 + 20));
// 花园里放秘密的三样东西，在地面高度：坐台上两只垫子中间的一封信，东墙边小木架上的留言本，花盆旁边装回忆的木盒子。
// 球滚到它们旁边，就打开对应的那一页。
export const gardenObjects = {
  letter: new THREE.Vector3(56 * 40, gardenLevel * 40 + 60, -40),
  guestbook: new THREE.Vector3(64.5 * 40, gardenLevel * 40 + 20, 110),
  memories: new THREE.Vector3(57.4 * 40, gardenLevel * 40 + 20, -190),
} as const;

// 走廊两旁的碎块：像走廊是从一大块东西上切下来的，剩下的碎块还飘在旁边。位置每周重新排一次，按周数算，同一周所有人看到的一样。
// 碎块只放在每扇门正对面的那一侧附近，门后的视线不往那里伸。远离镜头那一侧（-x）的碎块比走廊高两层以上，跳不上去；
// 靠近镜头那一侧（+x）的碎块在走廊以下八层以外，球掉到那么深之前已经回到起点，不会被困在上面。
// 那扇看不见的门所在的那一排不放碎块，门后的视线会从那里伸出去。
const weekOrigin = Date.UTC(2026, 0, 5);
export const sceneryWeek = (time: number): number => Math.floor((time - weekOrigin) / 604800000);
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}
export function corridorScenery(week: number): BlockData[] {
  const random = seeded(week * 7919 + 13);
  const pick = (from: number, to: number): number => from + Math.floor(random() * (to - from + 1));
  // side 是门正对面那一侧：+1 为 +x。gz 是门所在的那一排，那里有一块带尖刺的方块，或者那扇看不见的门。
  const spots = doors.filter((door) => door.z !== secretDoorPosition.z).map((door) => ({ side: door.side === 'left' ? 1 : -1, gz: Math.round(door.z / 40) }));
  const blocks: BlockData[] = [];
  for (const spot of spots) {
    for (let count = pick(1, 3); count > 0; count -= 1) {
      const gx = spot.side * pick(spot.side > 0 ? 5 : 5, 10), gz = spot.gz + pick(-2, 2);
      const gy = spot.side > 0 ? -pick(8, 13) : pick(2, 5);
      const shape = pick(0, 3);
      const cells: [number, number, number][] = [[gx, gy, gz]];
      if (shape === 1) cells.push([gx + spot.side, gy, gz]);
      if (shape === 2) cells.push([gx, gy, gz + 1], [gx + spot.side, gy, gz + 1]);
      for (const [x, y, z] of cells) if (!blocks.some((block) => block.gx === x && block.gy === y && block.gz === z)) blocks.push(standard(x, y, z));
      if (shape === 3) blocks.push(spike(gx, gy + 1, gz));
    }
  }
  return blocks;
}
const sceneryBlocks = corridorScenery(sceneryWeek(Date.now()));

// 暗路：走廊上那扇看不见的门后面，一条一格宽、弯来弯去往下走的小路，四周是黑的，只有球附近几格看得见。
// 一路往西，转了好几个弯，一共往下八层；每一跳隔一格、上下最多一层，或者同一高度隔两格，倒着也走得回去。
// 尽头是另一扇看不见的门，出去是塔区广场的东边。darkRoute 是一步步站脚的地方，单元测试用真实物理两个方向都走一遍。
const darkBlocks: BlockData[] = [];
export const darkRoute: THREE.Vector3[] = [];
// cells 是这一段的方块；points 是在这一段上依次站到的格子（格坐标，高度是方块那一层）。
const path = (cells: BlockData[], ...points: [number, number, number][]): void => {
  darkBlocks.push(...cells);
  for (const [gx, gy, gz] of points) darkRoute.push(standing(gx, gy, gz));
};
path(slab(127, 130, 0, 0, 0), [129, 0, 0], [127, 0, 0]);
path(slab(125, 125, -1, -3, 0), [125, -1, 0], [125, -1, -3]);
path(slab(123, 125, -2, -5, -5), [125, -2, -5], [123, -2, -5]);
path([standard(121, -2, -5)], [121, -2, -5]);
path([standard(118, -2, -5)], [118, -2, -5]);
path(slab(118, 118, -3, -3, -1), [118, -3, -3], [118, -3, -1]);
path([standard(118, -3, 1)], [118, -3, 1]);
path(slab(114, 116, -4, 1, 1), [116, -4, 1], [114, -4, 1]);
path(slab(114, 114, -3, 3, 4), [114, -3, 3], [114, -3, 4]);
path(slab(109, 114, -4, 6, 6), [114, -4, 6], [109, -4, 6]);
path([standard(107, -5, 6)], [107, -5, 6]);
path(slab(107, 107, -5, 2, 4), [107, -5, 4], [107, -5, 2]);
path([standard(107, -6, 0)], [107, -6, 0]);
path([standard(107, -6, -2)], [107, -6, -2]);
path(slab(103, 105, -7, -2, -2), [105, -7, -2], [103, -7, -2]);
// 尽头是一块 4×3 的平台，门立在最西边那一格的正中。
path(slab(98, 101, -8, -3, -1), [101, -8, -2], [99, -8, -2]);
// 暗路两头的门：在走廊上和塔区广场东边那一格的正中，平时看不见，球走到跟前才显出来。
const darkEntry = standing(130, 0, 0), darkExit = standing(98, -8, -2), plazaSecret = standing(5, P, 10);

// 页面房间：每扇站点入口门的另一侧是一块五格宽、七格深的地面。地面离门最远的那条边上投出一张卡片，见 src/mono/page-card.ts。
// forward 是从门往房间里走的方向；origin 是门在这个房间里的位置（地面高度）；card 是卡片底边的中点，在那条边上、地面的高度。
// 卡片高 135：右侧的门后，房间在走廊和镜头之间，卡片立在最远的那条边上，画面上正好不越过门槛。
export interface PageRoom { room: string; door: DoorConfig; origin: THREE.Vector3; forward: THREE.Vector3; card: THREE.Vector3 }
export const cardWidth = 180, cardHeight = 135;
const roomDepth = 7;
const roomCells = (base: number, direction: number): BlockData[] =>
  Array.from({ length: roomDepth }, (_, index) => slab(base + direction * index, base + direction * index, 0, -2, 2)).flat();

// 门：front 一侧是 normal 指向的房间，back 是另一侧。position 和 twin 是同一扇门在两个房间里的位置（球站在门正中时球心的位置）。
// secret 是暗路两头的门：门扇上什么也不画，front 那一侧平时看不见。
export interface Portal { id: string; kind: 'site' | 'key' | 'pair' | 'secret'; front: string; back: string;
  position: THREE.Vector3; twin: THREE.Vector3; normal: THREE.Vector3; door?: DoorConfig }
export const lockedDoor = new THREE.Vector3(0, spawn.y, corridorEndZ + 20);
const pagePortals: Portal[] = [];
const pageBlocks = new Map<string, BlockData[]>();
export const pageRooms: PageRoom[] = [];
doors.forEach((door, index) => {
  const room = `page:${door.id}`;
  const base = 200 + index * 30;
  // 左侧的门朝 +x 开向走廊，房间往 -x 方向延伸；右侧相反。
  const direction = door.side === 'left' ? -1 : 1;
  const twin = standing(base, 0, 0);
  const forward = new THREE.Vector3(direction, 0, 0);
  pageBlocks.set(room, roomCells(base, direction));
  pagePortals.push({ id: door.id, kind: 'site', front: 'outside', back: room, position: doorPosition(door), twin,
    normal: new THREE.Vector3(-direction, 0, 0), door });
  pageRooms.push({ room, door, origin: twin.clone().setY(20), forward, card: twin.clone().addScaledVector(forward, (roomDepth - 1) * 40 + 20).setY(20) });
});
export const portals: readonly Portal[] = [
  ...pagePortals,
  { id: 'key', kind: 'key', front: 'outside', back: 'well', position: lockedDoor, twin: standing(60, 0, 2), normal: new THREE.Vector3(0, 0, 1) },
  { id: 'pair', kind: 'pair', front: 'outside', back: 'coop', position: standing(-4, plazaLevel, 3), twin: standing(coopX, 0, 4), normal: new THREE.Vector3(0, 0, 1) },
  { id: 'dark', kind: 'secret', front: 'outside', back: 'dark', position: secretDoorPosition, twin: darkEntry, normal: new THREE.Vector3(1, 0, 0) },
  { id: 'dark-exit', kind: 'secret', front: 'outside', back: 'dark', position: plazaSecret, twin: darkExit, normal: new THREE.Vector3(-1, 0, 0) },
];

// 每个房间里画成黑底白线的方块，按相距很远的几片分开：走廊和塔区同属室外，但从来不会同时出现在画面里。
export const roomBlocks: ReadonlyMap<string, readonly (readonly BlockData[])[]> = new Map<string, readonly (readonly BlockData[])[]>([
  ['outside', [corridorBlocks(), towerBlocks, sceneryBlocks]], ['well', [wellBlocks]], ['coop', [coopBlocks]], ['dark', [darkBlocks]],
  ...[...pageBlocks].map(([room, blocks]): [string, BlockData[][]] => [room, [blocks]]),
]);

// 检查点的旗子立在平台正中，底座的方框四周留有空地。
export const checkpoints: readonly { room: string; position: THREE.Vector3 }[] = [
  { room: 'outside', position: standing(-23, P + 2, 10) },
  { room: 'outside', position: standing(-37, P + 2, 10) },
  { room: 'outside', position: standing(-41, P + 5, -3.5) },
  { room: 'outside', position: ringCheckpoint },
  { room: 'coop', position: standing(coopX, 0, -35) },
];

// 区域：球站在哪个区域里，重来时就回到那个区域的入口；区域所在的一柱空间一直算到它的地面以下才算掉出世界。
interface Zone { room: string; min: THREE.Vector3; max: THREE.Vector3; entry: THREE.Vector3 }
const zone = (room: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, entry: THREE.Vector3): Zone => ({
  room, min: new THREE.Vector3(x0 * 40 - 20, y0 * 40 - 20, z0 * 40 - 20), max: new THREE.Vector3(x1 * 40 + 20, y1 * 40 + 60, z1 * 40 + 20), entry });
const towerZone = zone('outside', -5, 5, plazaLevel, plazaLevel + 4, 3, 17, towerArrival);
// 跑酷路线所在的范围。在这里掉下去，回到最后碰到的旗子；还没碰到旗子时回到第一块台子前面的广场边。
export const parkourZone = zone('outside', -48, -6, plazaLevel, plazaLevel + summitLevel + 4, -10, 11, standing(-4, P, 10));
const gardenZone = zone('garden', 55, 66, gardenLevel, gardenLevel + 8, -6, 5, gardenArrival);
const zones: readonly Zone[] = [
  { room: 'outside', min: new THREE.Vector3(-100, 0, corridorEndZ), max: new THREE.Vector3(100, 200, corridorStartZ), entry: spawn },
  parkourZone,
  towerZone,
  zone('coop', coopX - 6, coopX + 6, 0, 5, -37, 4, standing(coopX, 0, 2)),
  zone('well', 57, 63, 0, 5, -6, 2, standing(60, 0, 1)),
  zone('dark', 98, 130, -8, 1, -5, 6, darkRoute[0]),
  gardenZone,
  ...pageRooms.map(({ room, origin, forward }) => {
    const base = origin.x / 40, far = base + forward.x * (roomDepth - 1);
    return zone(room, Math.min(base, far), Math.max(base, far), 0, 5, -2, 2, standing(base + forward.x, 0, 0));
  }),
];
const inside = ({ min, max }: Zone, position: THREE.Vector3, margin = 0): boolean =>
  position.x >= min.x - margin && position.x <= max.x + margin && position.z >= min.z - margin && position.z <= max.z + margin;
const zoneAt = (position: THREE.Vector3): Zone | undefined =>
  zones.find((candidate) => inside(candidate, position) && position.y >= candidate.min.y && position.y <= candidate.max.y);
export const zoneEntry = (position: THREE.Vector3): THREE.Vector3 | undefined => zoneAt(position)?.entry;
// 球所在的房间。各个房间的坐标互不重叠，所以只看位置就能确定；不在任何区域里时算室外。
export const roomAt = (position: THREE.Vector3): string => zones.find((candidate) => candidate.room !== 'outside'
  && inside(candidate, position, 60) && position.y >= candidate.min.y - 1200 && position.y <= candidate.max.y + 200)?.room ?? 'outside';
export const inParkour = (position: THREE.Vector3): boolean => inside(parkourZone, position, 120) && position.y > plazaLevel * 40 - 400;
export function fallLimit(position: THREE.Vector3): number {
  if (inParkour(position)) return plazaLevel * 40 - 300;
  // 已经在塔区广场或花园的高度附近时，掉出去的球一直往下掉，直到接回走廊上方。
  for (const [candidate, level] of [[towerZone, plazaLevel], [gardenZone, gardenLevel]] as const) {
    if (position.y < level * 40 + 800 && position.y > level * 40 - 2100 && inside(candidate, position, 2000)) return level * 40 - 2100;
  }
  const floors = zones.filter((candidate) => inside(candidate, position, 60)).map(({ min }) => min.y);
  return Math.min(spawn.y, ...floors) - 300;
}
export const inGarden = (position: THREE.Vector3): boolean =>
  Math.abs(position.x - wellCenter.x) < 260 && Math.abs(position.z - wellCenter.z) < 260 && position.y < gardenLevel * 40 + 400;

// 从塔区广场或花园掉下去，会从走廊起点的上方掉回来：世界在竖直方向上首尾相接。
export const loopArrival = new THREE.Vector3(spawn.x, spawn.y + 600, spawn.z);
export const loopsToStart = (position: THREE.Vector3): boolean =>
  (!inParkour(position) && inside(towerZone, position, 2000) && position.y < plazaLevel * 40 - 260 && position.y > plazaLevel * 40 - 2000)
  || (inside(gardenZone, position, 2000) && position.y < gardenLevel * 40 - 260);

export const walkableBlocks: readonly BlockData[] = [...[...roomBlocks.values()].flat(2), ...gardenFloor, ...gardenSeat];
export const solidBlocks: readonly BlockData[] = [...walkableBlocks, ...gardenWalls];
