import * as THREE from 'three';
import type { VisualBuilder } from './mono/objects';
import { hasKey, showKeyInHeader, takeKey } from './key';
import { inParkour, onSummit, summit } from './world';
import keySymbol from './mono/icons/key-symbol.svg?raw';

// 跑酷路线的柱顶只有一把浮着的钥匙，碰到就捡起来，和在网页形态里捡到的是同一把。
// 站上柱顶以后按 R 回到柱顶，从柱顶跳下去接回走廊上方；踏上别的地方以后恢复平常的重来位置。
export class SummitKey {
  public readonly group = new THREE.Group();
  private readonly key: THREE.Group;
  private standing = false;
  private near = false;
  private spin = 0;

  public constructor(builder: VisualBuilder) {
    this.group.name = 'Summit';
    this.key = builder.createDoorGraphic(keySymbol, 34);
    this.key.name = 'SummitKey';
    this.key.visible = !hasKey();
    this.group.add(this.key);
    this.animate(0);
  }

  // 球站上过柱顶，之后还没有踏上别的地方。
  public get atop(): boolean { return this.standing; }
  // 钥匙一直在转；只在球在跑酷区附近时才需要每帧重画。
  public get animating(): boolean { return this.near && this.key.visible; }

  // 每个物理步调用一次。
  public step(position: THREE.Vector3, grounded: boolean): void {
    this.near = inParkour(position);
    if (this.key.visible && position.distanceTo(this.key.position) < 28) {
      takeKey(); showKeyInHeader();
      this.key.visible = false;
    }
    if (grounded) this.standing = onSummit(position);
  }

  // 钥匙绕竖直轴慢慢转，上下轻轻浮动。
  public animate(delta: number): void {
    this.spin += delta;
    this.key.position.copy(summit).add(new THREE.Vector3(0, 6 + Math.sin(this.spin * 2) * 3, 0));
    this.key.rotation.y = this.spin * 1.2;
  }
}
