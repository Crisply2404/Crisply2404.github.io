import * as THREE from 'three';
import type { Segment } from './mono/blocks';
import type { VisualBuilder } from './mono/objects';
import { doorTitleSegments } from './mono/door-title';
import { fixedStep } from './sceneConfig';
import { hasKey, showKeyInHeader, takeKey } from './key';
import { inParkour, onCourse, onSummit, summit } from './world';
import keySymbol from './mono/icons/key-symbol.svg?raw';

const bestKey = 'crisply2404-parkour-best';
const lineGap = 26;

const readBest = (): number | undefined => {
  try {
    const value = Number(localStorage.getItem(bestKey));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  } catch { return undefined; }
};
const format = (steps: number): string => {
  const tenths = Math.floor(steps * fixedStep * 10);
  const seconds = Math.floor(tenths / 10);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}.${tenths % 10}`;
};

// 跑酷的一趟：踏上路线开始计时，站上柱顶停下。中途掉下去、扎到刺或按 R 重来，各记一次重来。
// 回到广场或别的地方，这一趟作废，下次踏上路线重新计时。最好成绩记在这台设备的浏览器里。
// 柱顶浮着钥匙门的钥匙，碰到就捡起来，和在网页形态里捡到的是同一把。
export class SummitRun {
  public readonly group = new THREE.Group();
  private readonly key: THREE.Group;
  private readonly board = new THREE.Group();
  private state: 'idle' | 'running' | 'finished' = 'idle';
  private steps = 0;
  private retries = 0;
  private best = readBest();
  private newBest = false;
  private near = false;
  private spin = 0;

  public constructor(private readonly builder: VisualBuilder) {
    this.group.name = 'Summit';
    this.key = builder.createDoorGraphic(keySymbol, 34);
    this.key.name = 'SummitKey';
    this.key.visible = !hasKey();
    this.group.add(this.key, this.board);
    this.animate(0, Math.PI / 4);
    this.drawBoard();
  }

  public get finished(): boolean { return this.state === 'finished'; }
  // 钥匙一直在转；只在球在跑酷区附近时才需要每帧重画。
  public get animating(): boolean { return this.near && this.key.visible; }

  // 每个物理步调用一次。
  public step(position: THREE.Vector3, grounded: boolean): void {
    this.near = inParkour(position);
    if (this.state === 'running') this.steps += 1;
    if (this.key.visible && position.distanceTo(this.key.position) < 28) {
      takeKey(); showKeyInHeader();
      this.key.visible = false;
    }
    if (!grounded) return;
    if (onSummit(position)) {
      if (this.state === 'running') this.finish();
    } else if (onCourse(position)) {
      if (this.state === 'idle') { this.state = 'running'; this.steps = 0; this.retries = 0; }
    } else if (this.state !== 'idle') {
      this.state = 'idle'; this.drawBoard();
    }
  }

  public retry(): void { if (this.state === 'running') this.retries += 1; }

  // 钥匙绕竖直轴慢慢转，上下轻轻浮动；记录始终正对镜头，立在柱顶离镜头较远的一侧。
  public animate(delta: number, cameraAngle: number): void {
    this.spin += delta;
    this.key.position.copy(summit).add(new THREE.Vector3(0, 6 + Math.sin(this.spin * 2) * 3, 0));
    this.key.rotation.y = this.spin * 1.2;
    const back = new THREE.Vector3(-Math.sin(cameraAngle), 0, -Math.cos(cameraAngle)).multiplyScalar(44);
    this.board.position.copy(summit).add(back).setY(summit.y + 34);
    this.board.rotation.y = cameraAngle;
  }

  private finish(): void {
    this.state = 'finished';
    this.newBest = this.best === undefined || this.steps < this.best;
    if (this.newBest) {
      this.best = this.steps;
      try { localStorage.setItem(bestKey, String(this.steps)); } catch { /* 存不下时这一次的成绩照样显示。 */ }
    }
    this.drawBoard();
  }

  private drawBoard(): void {
    for (const child of [...this.board.children]) { (child as THREE.Mesh).geometry.dispose(); this.board.remove(child); }
    const lines = this.state === 'finished'
      ? [`TIME ${format(this.steps)}`, `RETRIES ${this.retries}`, this.newBest ? 'NEW BEST' : `BEST ${format(this.best!)}`]
      : this.best === undefined ? [] : [`BEST ${format(this.best)}`];
    lines.forEach((text, index) => {
      const offset = new THREE.Vector3(0, (lines.length - 1 - index) * lineGap, 0);
      const segments = doorTitleSegments(text).map(([a, b]): Segment => [a.clone().add(offset), b.clone().add(offset)]);
      const line = this.builder.createStroke(segments);
      line.material = this.builder.rendering.doorTitle;
      this.board.add(line);
    });
  }
}
