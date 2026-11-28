import * as THREE from 'three';
import type { BlockData } from './blocks';
import { PhysicsEngine, PlayerState } from './physics';
import { CONFIG } from './config';

export interface NavigationPoint {
  position: THREE.Vector3;
  jump: boolean;
}

export interface JumpConnection {
  from: THREE.Vector3;
  to: THREE.Vector3;
}

export function navigationForce(position: THREE.Vector3, velocity: THREE.Vector3, target: THREE.Vector3): THREE.Vector3 {
  const offset = target.clone().sub(position).setY(0);
  const distance = offset.length();
  const speed = Math.min(CONFIG.moveSpeed * CONFIG.friction / (1 - CONFIG.friction), Math.sqrt(2 * CONFIG.moveSpeed * distance), distance);
  const desired = offset.setLength(speed);
  return desired.multiplyScalar(1 / CONFIG.friction).sub(new THREE.Vector3(velocity.x, 0, velocity.z)).clampLength(0, CONFIG.moveSpeed);
}

// 方块格坐标编成一个整数，查找比字符串快得多。各个坐标的范围远小于 ±512。
const cell = (gx: number, gy: number, gz: number): number => ((gy + 512) * 1024 + (gx + 512)) * 1024 + (gz + 512);

interface Node { position: THREE.Vector3; region: number; jumps: { to: number; duration: number }[] }

export class SafetyNavigationGraph {
  // 可以站上去的方块顶面。
  private readonly surfaces = new Set<number>();
  // 连在一起的一片顶面算一个区域；不同区域之间走不过去，除非有跳跃连接。
  private readonly parents = new Map<number, number>();
  // 路径的拐点只可能在靠近边缘的格上，所以只有四周缺了顶面的格才作为拐点，空地中间的格不参与搜索。
  private readonly nodes: Node[] = [];
  private readonly regionNodes = new Map<number, number[]>();
  // 两个拐点之间能不能直着走过去，算过一次就记下来。
  private readonly clear = new Map<number, boolean>();
  private readonly walkSpeed = CONFIG.moveSpeed * CONFIG.friction / (1 - CONFIG.friction);

  public constructor(blocks: readonly BlockData[], jumps: readonly JumpConnection[] = []) {
    const occupied = new Set(blocks.map((block) => cell(block.gx, block.gy, block.gz)));
    const surfaces = blocks.filter((block) => block.type === 'standard' && !occupied.has(cell(block.gx, block.gy + 1, block.gz)));
    for (const block of surfaces) this.surfaces.add(cell(block.gx, block.gy, block.gz));
    for (const block of surfaces) {
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const neighbor = cell(block.gx + dx, block.gy, block.gz + dz);
        if (this.surfaces.has(neighbor)) this.join(cell(block.gx, block.gy, block.gz), neighbor);
      }
    }
    const index = new Map<number, number>();
    for (const block of surfaces) {
      const position = new THREE.Vector3(block.gx * 40, block.gy * 40 + 40.02, block.gz * 40);
      if (!this.isSafe(position)) continue;
      let edge = false;
      for (const dx of [-1, 0, 1]) for (const dz of [-1, 0, 1]) if (!this.surfaces.has(cell(block.gx + dx, block.gy, block.gz + dz))) edge = true;
      const isJumpEnd = jumps.some(({ from, to }) => from.distanceTo(position) < 0.1 || to.distanceTo(position) < 0.1);
      if (!edge && !isJumpEnd) continue;
      index.set(cell(block.gx, block.gy, block.gz), this.nodes.length);
      this.nodes.push({ position, region: 0, jumps: [] });
    }
    for (const connection of jumps) {
      const from = this.cellOf(connection.from), to = this.cellOf(connection.to);
      if (from === undefined || to === undefined || !index.has(from) || !index.has(to) || !this.isSafe(connection.from) || !this.isSafe(connection.to)) {
        throw new Error('Jump connection requires safe endpoints');
      }
      const physics = new PhysicsEngine(blocks);
      const player = new PlayerState();
      player.place(connection.from);
      player.grounded = true;
      player.jumpBuffer = 8;
      let reached = false;
      let duration = 0;
      for (let tick = 0; tick < 90; tick += 1) {
        const force = navigationForce(player.pos, player.vel, connection.to);
        if (!physics.step(player, force)) break;
        if (player.grounded && player.pos.distanceTo(connection.to) < 0.5) {
          reached = true;
          duration = tick + 1;
          break;
        }
        if (player.pos.y < connection.to.y - 100) break;
      }
      physics.dispose();
      if (!reached) throw new Error('Jump connection has no safe physical trajectory');
      this.nodes[index.get(from)!].jumps.push({ to: index.get(to)!, duration });
      this.join(from, to);
    }
    this.nodes.forEach((node, id) => {
      node.region = this.region(this.cellOf(node.position)!);
      const list = this.regionNodes.get(node.region) ?? [];
      list.push(id);
      this.regionNodes.set(node.region, list);
    });
  }

  public isSafe(position: THREE.Vector3): boolean {
    const gy = this.level(position.y);
    if (gy === undefined) return false;
    for (const dx of [-20, 0, 20]) {
      for (const dz of [-20, 0, 20]) {
        if (!this.supported(position.x + dx, gy, position.z + dz)) return false;
      }
    }
    return true;
  }

  public findPath(start: THREE.Vector3, target: THREE.Vector3): NavigationPoint[] {
    if (!this.isSafe(start) || !this.isSafe(target)) return [];
    // 起点和终点不在同一片相连的顶面上时，直接判定走不到。
    const region = this.region(this.cellOf(start)!);
    if (region !== this.region(this.cellOf(target)!)) return [];
    if (this.safeSegment(start, target)) return [{ position: target.clone(), jump: false }];
    // 搜索用的编号：0 是起点，1 是终点，其余是同一区域里的拐点。
    const candidates = this.regionNodes.get(region) ?? [];
    const positions = [start, target, ...candidates.map((id) => this.nodes[id].position)];
    const local = new Map(candidates.map((id, order) => [id, order + 2]));
    const costs = new Map([[0, 0]]);
    const cameFrom = new Map<number, { from: number; jump: boolean }>();
    const open = new Set([0]);
    const estimate = (id: number): number => costs.get(id)! + positions[id].distanceTo(target) / CONFIG.maxSpeed;
    while (open.size) {
      let current = -1;
      for (const id of open) if (current < 0 || estimate(id) < estimate(current)) current = id;
      if (current === 1) {
        const path: NavigationPoint[] = [];
        let cursor = current;
        while (cursor !== 0) {
          const previous = cameFrom.get(cursor)!;
          path.unshift({ position: positions[cursor].clone(), jump: previous.jump });
          cursor = previous.from;
        }
        return path;
      }
      open.delete(current);
      const origin = positions[current];
      const neighbors: { id: number; jump: boolean; duration: number }[] = [];
      if (current >= 2) {
        for (const jump of this.nodes[candidates[current - 2]].jumps) {
          const id = local.get(jump.to);
          if (id !== undefined) neighbors.push({ id, jump: true, duration: jump.duration });
        }
      }
      for (let id = 1; id < positions.length; id += 1) {
        if (id === current) continue;
        // 拐点之间的结果可以复用；起点和终点每次都不同，只能现算。
        const clear = current >= 2 && id >= 2 ? this.clearBetween(candidates[current - 2], candidates[id - 2]) : this.safeSegment(origin, positions[id]);
        if (clear) neighbors.push({ id, jump: false, duration: origin.distanceTo(positions[id]) / this.walkSpeed });
      }
      for (const edge of neighbors) {
        const cost = costs.get(current)! + edge.duration;
        if (cost < (costs.get(edge.id) ?? Infinity)) {
          costs.set(edge.id, cost);
          cameFrom.set(edge.id, { from: current, jump: edge.jump });
          open.add(edge.id);
        }
      }
    }
    return [];
  }

  // 空闲时提前算好拐点之间能不能直着走，点击时就不用等。hasTime 返回 false 时暂停；全部算完返回 true。
  public warm(hasTime: () => boolean): boolean {
    while (hasTime()) {
      const next = this.pending.next();
      if (next.done) return true;
      this.clearBetween(next.value[0], next.value[1]);
    }
    return false;
  }

  private readonly pending = this.pairs();

  private *pairs(): Generator<[number, number]> {
    for (const ids of this.regionNodes.values()) {
      for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) yield [ids[i], ids[j]];
    }
  }

  private clearBetween(a: number, b: number): boolean {
    const key = Math.min(a, b) * 65536 + Math.max(a, b);
    let result = this.clear.get(key);
    if (result === undefined) { result = this.safeSegment(this.nodes[a].position, this.nodes[b].position); this.clear.set(key, result); }
    return result;
  }

  // 球心在这个高度时脚下方块的层号；不是任何一层的站立高度时返回 undefined。
  private level(y: number): number | undefined {
    const gy = Math.round((y - 40.02) / 40);
    return Math.abs(y - (gy * 40 + 40.02)) < 0.1 ? gy : undefined;
  }

  // 点 (x, z) 正下方第 gy 层有没有可以站的顶面（含 0.001 的容差，落在两格交界上时两格都算）。
  private supported(x: number, gy: number, z: number): boolean {
    for (let gx = Math.ceil((x - 20.001) / 40); gx <= Math.floor((x + 20.001) / 40); gx += 1) {
      for (let gz = Math.ceil((z - 20.001) / 40); gz <= Math.floor((z + 20.001) / 40); gz += 1) {
        if (this.surfaces.has(cell(gx, gy, gz))) return true;
      }
    }
    return false;
  }

  // 球心正下方的那一格顶面。
  private cellOf(position: THREE.Vector3): number | undefined {
    const gy = this.level(position.y);
    if (gy === undefined) return undefined;
    for (let gx = Math.ceil((position.x - 20.001) / 40); gx <= Math.floor((position.x + 20.001) / 40); gx += 1) {
      for (let gz = Math.ceil((position.z - 20.001) / 40); gz <= Math.floor((position.z + 20.001) / 40); gz += 1) {
        if (this.surfaces.has(cell(gx, gy, gz))) return cell(gx, gy, gz);
      }
    }
    return undefined;
  }

  private region(key: number): number {
    let root = key;
    while (this.parents.has(root)) root = this.parents.get(root)!;
    // 沿途的格直接指向根，后面再查更快。
    let cursor = key;
    while (cursor !== root) { const next = this.parents.get(cursor)!; this.parents.set(cursor, root); cursor = next; }
    return root;
  }

  private join(a: number, b: number): void {
    const rootA = this.region(a), rootB = this.region(b);
    if (rootA !== rootB) this.parents.set(rootA, rootB);
  }

  private safeSegment(start: THREE.Vector3, end: THREE.Vector3): boolean {
    if (Math.abs(start.y - end.y) > 0.1) return false;
    const gy = this.level(start.y);
    if (gy === undefined) return false;
    // 每条支撑线与方块顶部的交集覆盖整个路径区间。只查这条支撑线经过的范围里的格。
    for (const dx of [-20, 0, 20]) for (const dz of [-20, 0, 20]) {
      const intervals: [number, number][] = [];
      const minX = Math.min(start.x, end.x) + dx - 20.001, maxX = Math.max(start.x, end.x) + dx + 20.001;
      const minZ = Math.min(start.z, end.z) + dz - 20.001, maxZ = Math.max(start.z, end.z) + dz + 20.001;
      const ox = start.x + dx, oz = start.z + dz, deltaX = end.x - start.x, deltaZ = end.z - start.z;
      for (let gx = Math.ceil(minX / 40); gx <= Math.floor(maxX / 40); gx += 1) {
        for (let gz = Math.ceil(minZ / 40); gz <= Math.floor(maxZ / 40); gz += 1) {
          if (!this.surfaces.has(cell(gx, gy, gz))) continue;
          let from = 0, to = 1;
          for (const [origin, delta, center] of [[ox, deltaX, gx * 40], [oz, deltaZ, gz * 40]]) {
            if (Math.abs(delta) < 0.000001) {
              if (Math.abs(origin - center) > 20.001) { to = -1; break; }
            } else {
              const a = (center - 20.001 - origin) / delta, b = (center + 20.001 - origin) / delta;
              from = Math.max(from, Math.min(a, b)); to = Math.min(to, Math.max(a, b));
            }
          }
          if (from <= to) intervals.push([from, to]);
        }
      }
      intervals.sort((a, b) => a[0] - b[0]);
      let covered = 0;
      for (const [from, to] of intervals) {
        if (from > covered) break;
        covered = Math.max(covered, to);
      }
      if (covered < 1) return false;
    }
    return true;
  }
}
