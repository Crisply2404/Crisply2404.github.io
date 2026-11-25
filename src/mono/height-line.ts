import * as THREE from 'three';
import type { BlockData } from './blocks';
import { CONFIG, VIEWPORT } from './config';
import type { VisualBuilder } from './objects';

// 短线段与间隔沿竖直方向各占 6 世界单位，从方块顶面向上排列。
export const heightLineDash = 6;
export const heightLinePeriod = 12;
// 摄像机俯角固定，屏幕空间圆形端帽沿竖直方向占据的世界高度保持不变。
const capHeight = CONFIG.thickness / 2 * Math.hypot(VIEWPORT.cameraDistance, VIEWPORT.cameraHeight) / VIEWPORT.cameraDistance;
const airborneGap = 1;

export class HeightLine extends THREE.Group {
  private readonly surfaces = new Map<string, number[]>();
  private readonly dashes = new THREE.Group();
  private readonly dash: THREE.Mesh;

  public constructor(builder: VisualBuilder, blocks: readonly BlockData[]) {
    super();
    this.name = 'HeightLine';
    for (const block of blocks) {
      if (block.type !== 'standard') continue;
      const key = `${block.gx}:${block.gz}`;
      const tops = this.surfaces.get(key) ?? [];
      tops.push(block.gy * CONFIG.blockSize + CONFIG.blockSize / 2);
      this.surfaces.set(key, tops);
    }
    for (const tops of this.surfaces.values()) tops.sort((a, b) => b - a);
    this.dash = builder.createStroke([[new THREE.Vector3(0, capHeight, 0), new THREE.Vector3(0, heightLineDash - capHeight, 0)]]);
    this.dash.name = 'HeightLineDash';
    this.dashes.name = 'HeightLineDashes';
    this.dashes.visible = false;
    this.dashes.add(this.dash);
    this.add(this.dashes);
  }

  // 父级球体朝向摄像机；线条抵消这项旋转，沿方块所在空间的竖直方向连接球心与下方顶面。
  public update(): void {
    const ball = this.parent;
    if (!ball) throw new Error('Height line requires a ball');
    this.quaternion.copy(ball.quaternion).invert();
    const center = ball.position;
    const top = this.surfaces.get(`${Math.round(center.x / CONFIG.blockSize)}:${Math.round(center.z / CONFIG.blockSize)}`)
      ?.find((surface) => surface <= center.y);
    const height = top === undefined ? 0 : center.y - top;
    this.dashes.visible = height - CONFIG.playerRadius > airborneGap;
    if (!this.dashes.visible) return;
    this.dashes.position.set(0, -height, 0);
    const count = Math.ceil(height / heightLinePeriod);
    while (this.dashes.children.length < count) {
      const dash = this.dash.clone();
      dash.position.y = this.dashes.children.length * heightLinePeriod;
      this.dashes.add(dash);
    }
    this.dashes.children.forEach((dash, index) => { dash.visible = index < count; });
  }
}
