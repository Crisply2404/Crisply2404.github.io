import * as THREE from 'three';
import type { Segment } from './blocks';
import type { DoorGraphics } from '../types';
import type { VisualBuilder } from './objects';
import { doorTitleCapHeight, doorTitleSegments } from './door-title';

// 页面房间地上的“纸”：把门后的页面画在地面上。有名称的门画页面标题和每篇文章一行的横线，
// 只有图形的门把图形放大画在纸的正中。forward 是从门往纸里走的方向，top 是页面上方所指的方向：
// 两者相同时标题在纸的远端，相反时标题在靠门的一端。
export const sheetCenterDepth = 140;
const titleCapHeight = 24, sheetNear = 20, sheetFar = 260;

export function createPageSheet(builder: VisualBuilder, origin: THREE.Vector3, forward: THREE.Vector3, top: THREE.Vector3,
  graphics: DoorGraphics, rows: number): THREE.Group {
  const sheet = new THREE.Group();
  sheet.name = 'PageSheet';
  // 本地 x 轴是阅读方向，y 轴指向页面上方，z 轴朝上。
  const right = new THREE.Vector3().crossVectors(top, new THREE.Vector3(0, 1, 0));
  sheet.matrix.makeBasis(right, top, new THREE.Vector3(0, 1, 0)).setPosition(origin.x, origin.y + 0.8, origin.z);
  sheet.matrixAutoUpdate = false;
  // down 是从页面上边缘往下的距离，换算成本地 y。
  const sign = forward.dot(top);
  const height = (down: number): number => sign > 0 ? sheetFar - down : -(sheetNear + down);
  if (graphics.title) {
    const scale = titleCapHeight / doorTitleCapHeight;
    const letters = doorTitleSegments(graphics.title.toUpperCase());
    const left = Math.min(...letters.flatMap(([start, end]) => [start.x, end.x]));
    const place = (point: THREE.Vector3): THREE.Vector3 => new THREE.Vector3((point.x - left) * scale - 72, point.y * scale + height(64), 0);
    sheet.add(builder.createStroke(letters.map(([start, end]): Segment => [place(start), place(end)])));
    const lines: Segment[] = Array.from({ length: rows }, (_, index): Segment =>
      [new THREE.Vector3(-72, height(108 + index * 30), 0), new THREE.Vector3(8 + (index * 37) % 60, height(108 + index * 30), 0)]);
    if (lines.length) {
      const list = builder.createStroke(lines);
      list.material = builder.rendering.fineStroke;
      sheet.add(list);
    }
  } else {
    const symbol = builder.createDoorGraphic(graphics.symbol, 110);
    symbol.position.set(0, sign * (sheetCenterDepth + 10), 0);
    sheet.add(symbol);
  }
  return sheet;
}
