export const speechRange = 240;
export const speechDuration = 8000;
export const speechCharacterLimit = 120;
export const speechSendInterval = 500;

export interface SpeechMessage {
  id: string;
  text: string;
  expiresAt: number;
}

// 秘密花园里的东西：一封信、几段回忆和一本留言本。它们只存在联机服务器上，不进仓库，也不进网页的代码；
// 服务器只发给它亲眼看着走进花园的连接：这颗球先在钥匙门前站过，再在井房里站过，之后服务器看到它一路往下掉，
// 最后站在花园的地面上。规则见 docs/adr/0007-explorable-world.md。
export interface GardenMemory { title: string; text: string; image?: string }
export interface GardenContent { letter: string; memories: GardenMemory[] }
export interface GardenEntry { text: string; at: number }
export const gardenLimits = { letter: 20000, memories: 40, memoryText: 4000, guestbookText: 140, guestbookEntries: 300, guestbookInterval: 30000 };

// 那三处的世界坐标，和 src/world.ts 里的钥匙门、井房和花园一致（tests/physics.test.ts 检查）。球站在地上时球心高 40.02。
export const gardenRoute = {
  standingY: 40.02,
  keyDoor: { x: 0, z: -1280, radius: 70 },
  well: { minX: 2260, maxX: 2540, minZ: -280, maxZ: 120 },
  garden: { minX: 2200, maxX: 2640, minZ: -240, maxZ: 200, floorY: -1559.98 },
  // 从井口掉到花园要一秒多，网页最多每 100 毫秒报一次位置，至少要看到这么多次往下掉。
  fallSamples: 5,
} as const;

// 一颗球走到了哪一步：0 还没到钥匙门，1 在钥匙门前站过，2 在井房里站过，3 掉进花园站住了。
export function gardenProgress(stage: number, fall: number, lastY: number | undefined, x: number, y: number, z: number): { stage: number; fall: number } {
  const { keyDoor, well, garden, standingY, fallSamples } = gardenRoute;
  const standing = Math.abs(y - standingY) < 12;
  const overWell = x >= well.minX && x <= well.maxX && z >= well.minZ && z <= well.maxZ;
  if (stage === 0 && standing && Math.hypot(x - keyDoor.x, z - keyDoor.z) < keyDoor.radius) return { stage: 1, fall: 0 };
  if (stage === 1 && standing && overWell) return { stage: 2, fall: 0 };
  if (stage === 2) {
    const falling = overWell && lastY !== undefined && y < lastY - 4 ? fall + 1 : fall;
    const landed = x >= garden.minX && x <= garden.maxX && z >= garden.minZ && z <= garden.maxZ && Math.abs(y - garden.floorY) < 12;
    return { stage: landed && falling >= fallSamples ? 3 : 2, fall: falling };
  }
  return { stage, fall };
}
