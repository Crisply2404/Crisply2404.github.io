import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { PhysicsEngine, PlayerState, physicsReady } from '../src/mono/physics';
import { CONFIG } from '../src/mono/config';
import { parkourRoute, solidBlocks } from '../src/world';

await physicsReady;
const physics = new PhysicsEngine(solidBlocks);

// 从 from 静止出发，朝 to 一直按方向键，离 to 还有 jumpAt 时起跳，起跳 hold 步后松开跳跃键（Infinity 表示一直按着）。
function attempt(from: THREE.Vector3, to: THREE.Vector3, jumpAt: number, hold: number): boolean {
  const player = new PlayerState();
  player.place(from);
  for (let tick = 0; tick < 4; tick += 1) physics.step(player, new THREE.Vector3());
  let jumpedAt = -1;
  for (let tick = 0; tick < 260; tick += 1) {
    const offset = to.clone().sub(player.pos).setY(0);
    const distance = offset.length();
    if (jumpedAt < 0 && player.grounded && distance <= jumpAt) { player.jump(true, false); jumpedAt = tick; }
    if (jumpedAt >= 0 && tick - jumpedAt === hold) player.jump(false, true);
    const force = distance > 8 ? offset.normalize().multiplyScalar(CONFIG.moveSpeed) : new THREE.Vector3();
    if (!physics.step(player, force)) return false;
    if (player.pos.y < to.y - 200) return false;
    if (player.grounded && Math.abs(player.pos.y - to.y) < 2 && Math.hypot(player.pos.x - to.x, player.pos.z - to.z) < 26) return true;
  }
  return false;
}

function reachable(from: THREE.Vector3, to: THREE.Vector3): boolean {
  if (attempt(from, to, -1, 0)) return true;
  for (const hold of [Infinity, 12, 8, 5, 3]) {
    for (let jumpAt = 30; jumpAt <= 320; jumpAt += 6) if (attempt(from, to, jumpAt, hold)) return true;
  }
  return false;
}

test('跑酷路线的每一步都能用真实物理跳过去', () => {
  const failed: string[] = [];
  for (let index = 1; index < parkourRoute.length; index += 1) {
    const [from, to] = [parkourRoute[index - 1], parkourRoute[index]];
    if (!reachable(from, to)) failed.push(`${index}: (${from.x / 40}, ${Math.round((from.y - 40.02) / 40)}, ${from.z / 40}) → (${to.x / 40}, ${Math.round((to.y - 40.02) / 40)}, ${to.z / 40})`);
  }
  assert.deepEqual(failed, []);
});
