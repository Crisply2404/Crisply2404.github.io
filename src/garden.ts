import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { CONFIG } from './mono/config';
import { gardenBounds, gardenLevel } from './world';

// 秘密花园的画面：Frutiger Aero 风格的一间屋子，使用普通的光照材质，和别处的黑底白线分开绘制。
// 球体的位置和物理仍由游戏计算，这里只负责把它们画成带高光的玻璃珠。
export interface GardenBall { id: string; position: THREE.Vector3; local: boolean }

const floorY = gardenLevel * 40 + 20;
const wallHeight = 220;
const ballColors = [0x8be04e, 0xff9f43, 0xff7eb6, 0xa78bfa, 0xffd84d];

function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Garden textures require Canvas 2D');
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function cloud(context: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  for (const [dx, dy, radius] of [[0, 0, 1], [-0.9, 0.25, 0.7], [0.9, 0.2, 0.75], [0.35, -0.45, 0.7], [-0.4, -0.3, 0.6]]) {
    const gradient = context.createRadialGradient(x + dx * size, y + dy * size, 0, x + dx * size, y + dy * size, radius * size);
    gradient.addColorStop(0, 'rgba(255,255,255,0.95)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(x - size * 2, y - size * 2, size * 4, size * 4);
  }
}

function skyTexture(withHill: boolean): THREE.CanvasTexture {
  return canvasTexture(512, 512, (context) => {
    const sky = context.createLinearGradient(0, 0, 0, 512);
    sky.addColorStop(0, '#2f9cf2'); sky.addColorStop(0.55, '#8fd3ff'); sky.addColorStop(1, '#e9f8ff');
    context.fillStyle = sky; context.fillRect(0, 0, 512, 512);
    cloud(context, 120, 150, 46); cloud(context, 370, 95, 60); cloud(context, 300, 250, 34);
    if (!withHill) return;
    const sun = context.createRadialGradient(410, 70, 0, 410, 70, 190);
    sun.addColorStop(0, 'rgba(255,255,235,0.95)'); sun.addColorStop(0.25, 'rgba(255,250,210,0.45)'); sun.addColorStop(1, 'rgba(255,250,210,0)');
    context.fillStyle = sun; context.fillRect(0, 0, 512, 512);
    const hill = context.createLinearGradient(0, 330, 0, 512);
    hill.addColorStop(0, '#9be564'); hill.addColorStop(1, '#3fb53a');
    context.fillStyle = hill;
    context.beginPath(); context.moveTo(0, 420);
    context.bezierCurveTo(120, 330, 250, 350, 330, 400); context.bezierCurveTo(400, 440, 470, 380, 512, 390);
    context.lineTo(512, 512); context.lineTo(0, 512); context.fill();
  });
}

export class Garden {
  private readonly scene = new THREE.Scene();
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly walls: { object: THREE.Object3D; normal: THREE.Vector3 }[] = [];
  private readonly curtains: { geometry: THREE.BufferGeometry; base: Float32Array; phase: number }[] = [];
  private readonly bubbles: { mesh: THREE.Mesh; speed: number; phase: number }[] = [];
  private readonly balls = new Map<string, { ball: THREE.Mesh; gloss: THREE.Sprite; shadow: THREE.Mesh }>();
  private readonly ballGeometry = new THREE.SphereGeometry(CONFIG.playerRadius, 48, 32);
  private readonly shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly glossTexture: THREE.Texture;
  private readonly shadowTexture: THREE.Texture;
  private readonly center = gardenBounds.getCenter(new THREE.Vector3());
  private time = 0;

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    const generator = new THREE.PMREMGenerator(renderer);
    this.environment = generator.fromScene(new RoomEnvironment(), 0.04);
    generator.dispose();
    renderer.setRenderTarget(null);
    this.scene.environment = this.environment.texture;
    this.scene.background = skyTexture(false);
    this.glossTexture = canvasTexture(64, 64, (context) => {
      const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 30);
      gradient.addColorStop(0, 'rgba(255,255,255,0.95)'); gradient.addColorStop(0.5, 'rgba(255,255,255,0.5)'); gradient.addColorStop(1, 'rgba(255,255,255,0)');
      context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
    });
    this.shadowTexture = canvasTexture(64, 64, (context) => {
      const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 30);
      gradient.addColorStop(0, 'rgba(20,70,30,0.55)'); gradient.addColorStop(1, 'rgba(20,70,30,0)');
      context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
    });
    this.scene.add(new THREE.HemisphereLight(0xeaf6ff, 0x8fd66a, 0.5));
    const sun = new THREE.DirectionalLight(0xffe9c2, 1.5);
    sun.position.set(this.center.x - 300, floorY + 520, this.center.z - 240);
    sun.target.position.copy(this.center).setY(floorY);
    this.scene.add(sun, sun.target);
    this.buildRoom();
    this.buildBubbles();
  }

  public render(camera: THREE.OrthographicCamera, balls: readonly GardenBall[], delta: number): void {
    this.time += delta;
    const toCamera = camera.getWorldDirection(new THREE.Vector3()).negate();
    // 位于镜头和屋内之间的两面墙不画，屋子始终朝镜头敞开。
    for (const wall of this.walls) wall.object.visible = wall.normal.dot(toCamera) > 0.05;
    for (const curtain of this.curtains) {
      const position = curtain.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let index = 0; index < position.count; index += 1) {
        const x = curtain.base[index * 3], y = curtain.base[index * 3 + 1];
        const hang = THREE.MathUtils.clamp((200 - y) / 150, 0, 1);
        position.setZ(index, Math.sin(x * 0.32 + this.time * 1.1 + curtain.phase) * 3.2 * (0.35 + hang * 0.65)
          + Math.sin(this.time * 0.6 + curtain.phase * 2 + y * 0.02) * 4 * hang);
      }
      position.needsUpdate = true;
      curtain.geometry.computeVertexNormals();
    }
    for (const bubble of this.bubbles) {
      const height = (this.time * bubble.speed + bubble.phase) % 1;
      bubble.mesh.position.y = floorY + 20 + height * (wallHeight + 60);
      bubble.mesh.position.x += Math.sin(this.time * 0.8 + bubble.phase * 20) * 0.05;
      const fade = Math.min(1, height * 6, (1 - height) * 5);
      (bubble.mesh.material as THREE.MeshPhysicalMaterial).opacity = 0.34 * fade;
    }
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const seen = new Set<string>();
    for (const { id, position, local } of balls) {
      seen.add(id);
      let entry = this.balls.get(id);
      if (!entry) { entry = this.createBall(id, local); this.balls.set(id, entry); }
      entry.ball.position.copy(position);
      entry.gloss.position.copy(position).addScaledVector(right, -6.5).addScaledVector(up, 9).addScaledVector(toCamera, CONFIG.playerRadius + 1);
      const onSeat = position.x < gardenBounds.min.x + 44 && position.z > gardenBounds.min.z + 70 && position.z < gardenBounds.min.z + 290;
      const ground = floorY + (onSeat ? 40 : 0);
      const lift = Math.max(0, position.y - CONFIG.playerRadius - ground);
      entry.shadow.position.set(position.x, ground + 0.6, position.z);
      entry.shadow.scale.setScalar(48 + lift * 0.25);
      (entry.shadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(1 - lift / 160, 0.15, 1);
    }
    for (const [id, entry] of this.balls) if (!seen.has(id)) {
      this.scene.remove(entry.ball, entry.gloss, entry.shadow);
      (entry.ball.material as THREE.Material).dispose(); entry.gloss.material.dispose(); (entry.shadow.material as THREE.Material).dispose();
      this.balls.delete(id);
    }
    this.renderer.setRenderTarget(null);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.scene, camera);
  }

  public dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Sprite) {
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          (material as THREE.MeshStandardMaterial).map?.dispose();
          material.dispose();
        }
      }
    });
    (this.scene.background as THREE.Texture).dispose();
    this.environment.dispose(); this.glossTexture.dispose(); this.shadowTexture.dispose();
  }

  private createBall(id: string, local: boolean): { ball: THREE.Mesh; gloss: THREE.Sprite; shadow: THREE.Mesh } {
    let hash = 0;
    for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
    const color = new THREE.Color(local ? 0x2fa8ff : ballColors[hash % ballColors.length]);
    const ball = new THREE.Mesh(this.ballGeometry, new THREE.MeshPhysicalMaterial({
      color, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.5,
      emissive: color, emissiveIntensity: 0.22,
    }));
    const gloss = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glossTexture, transparent: true, depthWrite: false }));
    gloss.scale.set(17, 11, 1);
    const shadow = new THREE.Mesh(this.shadowGeometry, new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false }));
    this.scene.add(ball, gloss, shadow);
    return { ball, gloss, shadow };
  }

  private buildRoom(): void {
    const { min, max } = gardenBounds;
    const width = max.x - min.x, depth = max.z - min.z;
    const grass = canvasTexture(512, 512, (context) => {
      context.fillStyle = '#58b944'; context.fillRect(0, 0, 512, 512);
      for (let index = 0; index < 5200; index += 1) {
        const x = Math.random() * 512, y = Math.random() * 512, length = 3 + Math.random() * 6;
        context.strokeStyle = `hsla(${100 + Math.random() * 28}, ${52 + Math.random() * 22}%, ${30 + Math.random() * 26}%, 0.6)`;
        context.lineWidth = 1.1;
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + (Math.random() - 0.5) * 3, y - length); context.stroke();
      }
    });
    grass.wrapS = grass.wrapT = THREE.RepeatWrapping; grass.repeat.set(2, 2);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ map: grass, roughness: 0.95, color: 0xb4c0ae, envMapIntensity: 0.25 }));
    floor.position.set(this.center.x, floorY, this.center.z);
    const slab = new THREE.Mesh(new THREE.BoxGeometry(width + 20, 26, depth + 20), this.gloss(0xffffff));
    slab.position.set(this.center.x, floorY - 13.2, this.center.z);
    this.scene.add(floor, slab);

    // 朝向屋内的法线：北墙在 z 最小处，西墙在 x 最小处，这两面带窗。
    this.addWall(this.windowWall(width, [56, 62, 196, 128], 320), new THREE.Vector3(min.x, floorY, min.z - 10), 0, new THREE.Vector3(0, 0, 1));
    this.addWall(this.windowWall(depth, [70, 62, 250, 128]), new THREE.Vector3(min.x - 10, floorY, max.z), Math.PI / 2, new THREE.Vector3(1, 0, 0));
    for (const [position, size, normal] of [
      [new THREE.Vector3(this.center.x, floorY + wallHeight / 2, max.z + 5), new THREE.Vector3(width + 20, wallHeight, 10), new THREE.Vector3(0, 0, -1)],
      [new THREE.Vector3(max.x + 5, floorY + wallHeight / 2, this.center.z), new THREE.Vector3(10, wallHeight, depth + 20), new THREE.Vector3(-1, 0, 0)],
    ] as const) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), this.gloss(0xffffff));
      wall.position.copy(position);
      this.scene.add(wall); this.walls.push({ object: wall, normal });
    }

    // 窗边的坐台和两只垫子。
    const seat = new THREE.Mesh(new THREE.BoxGeometry(40, 40, 200), this.gloss(0xffffff));
    seat.position.set(min.x + 20, floorY + 20, min.z + 180);
    this.scene.add(seat);
    for (const [offset, color] of [[-52, 0x38c6f4], [48, 0x8be04e]] as const) {
      const cushion = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), this.gloss(color, 0.35));
      cushion.scale.set(17, 5, 40); cushion.position.set(min.x + 20, floorY + 43, min.z + 180 + offset);
      this.scene.add(cushion);
    }

    // 墙角的花盆：一格见方的白色花盆，上面是一丛向外散开的叶子。
    const pot = new THREE.Mesh(new THREE.BoxGeometry(38, 40, 38), this.gloss(0xffffff));
    pot.position.set(min.x + 20, floorY + 20, min.z + 20);
    this.scene.add(pot);
    const leaf = new THREE.SphereGeometry(1, 20, 12);
    for (let index = 0; index < 9; index += 1) {
      const blade = new THREE.Mesh(leaf, this.gloss(index % 2 ? 0x3fb53a : 0x6fd24c, 0.3));
      const angle = index / 9 * Math.PI * 2, lean = index % 3 === 0 ? 0.15 : 0.55;
      blade.scale.set(6, 24, 2.2);
      blade.position.set(min.x + 20 + Math.sin(angle) * 9 * lean * 2, floorY + 58, min.z + 20 + Math.cos(angle) * 9 * lean * 2);
      blade.rotation.set(Math.cos(angle) * lean, 0, -Math.sin(angle) * lean);
      this.scene.add(blade);
    }

    // 阳光从西窗照到草地上。
    const light = canvasTexture(256, 256, (context) => {
      context.filter = 'blur(10px)';
      context.fillStyle = 'rgba(255,246,205,0.95)';
      context.beginPath(); context.roundRect(30, 40, 196, 176, 26); context.fill();
      context.globalCompositeOperation = 'destination-out';
      context.fillStyle = 'rgba(0,0,0,0.6)'; context.fillRect(122, 30, 12, 200);
    });
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(250, 180).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: light, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
    patch.position.set(min.x + 185, floorY + 0.4, this.center.z + 10);
    patch.geometry.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, 0, 0, 0.35, 0));
    // 北窗照进来的一块小一些、淡一些。
    const second = new THREE.Mesh(new THREE.PlaneGeometry(170, 130).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map: light, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
    second.position.set(min.x + 170, floorY + 0.5, min.z + 105);
    this.scene.add(patch, second);
  }

  private gloss(color: number, roughness = 0.18): THREE.MeshPhysicalMaterial {
    return new THREE.MeshPhysicalMaterial({ color: color === 0xffffff ? 0xf3f1ea : color, roughness, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 0.55 });
  }

  // 一面带圆角窗洞的墙：墙面在本地 XY 平面，朝屋内的一面是 +z。door 是门中心的本地 x。
  private windowWall(length: number, [x, y, w, h]: readonly [number, number, number, number], door?: number): THREE.Group {
    const group = new THREE.Group();
    const shape = new THREE.Shape();
    // 门洞从地面开到 96 高、80 宽，直接通向屋外的天空。
    shape.moveTo(-10, 0);
    if (door !== undefined) { shape.lineTo(door - 40, 0); shape.lineTo(door - 40, 96); shape.lineTo(door + 40, 96); shape.lineTo(door + 40, 0); }
    shape.lineTo(length + 10, 0); shape.lineTo(length + 10, wallHeight); shape.lineTo(-10, wallHeight); shape.closePath();
    const hole = new THREE.Path(); const radius = 22;
    hole.moveTo(x + radius, y); hole.lineTo(x + w - radius, y); hole.quadraticCurveTo(x + w, y, x + w, y + radius);
    hole.lineTo(x + w, y + h - radius); hole.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    hole.lineTo(x + radius, y + h); hole.quadraticCurveTo(x, y + h, x, y + h - radius);
    hole.lineTo(x, y + radius); hole.quadraticCurveTo(x, y, x + radius, y);
    shape.holes.push(hole);
    group.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 10, bevelEnabled: false, curveSegments: 10 }), this.gloss(0xffffff)));
    // 窗外的景色贴在墙体厚度以内，从哪个角度看都不会露到墙外。
    const view = new THREE.Mesh(new THREE.PlaneGeometry(w + 4, h + 4), new THREE.MeshBasicMaterial({ map: skyTexture(true) }));
    view.position.set(x + w / 2, y + h / 2, 1);
    const streak = canvasTexture(128, 128, (context) => {
      const gradient = context.createLinearGradient(0, 128, 128, 0);
      gradient.addColorStop(0.3, 'rgba(255,255,255,0)'); gradient.addColorStop(0.42, 'rgba(255,255,255,0.5)');
      gradient.addColorStop(0.5, 'rgba(255,255,255,0.08)'); gradient.addColorStop(0.58, 'rgba(255,255,255,0.3)'); gradient.addColorStop(0.66, 'rgba(255,255,255,0)');
      context.fillStyle = gradient; context.fillRect(0, 0, 128, 128);
    });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: streak, transparent: true, depthWrite: false }));
    glass.position.set(x + w / 2, y + h / 2, 5);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.2, w + 70, 16).rotateZ(Math.PI / 2), this.gloss(0x38c6f4, 0.05));
    rod.position.set(x + w / 2, 202, 16);
    // 窗格：一横一竖两根白色的窗棂。
    const bars = [new THREE.Mesh(new THREE.BoxGeometry(5, h, 5), this.gloss(0xffffff)), new THREE.Mesh(new THREE.BoxGeometry(w, 5, 5), this.gloss(0xffffff))];
    for (const bar of bars) bar.position.set(x + w / 2, y + h / 2, 5);
    group.add(view, glass, rod, ...bars);
    for (const side of [0, 1]) {
      const panel = new THREE.PlaneGeometry(62, 152, 14, 10);
      panel.translate(side ? x + w - 16 : x + 16, 124, 0);
      const mesh = new THREE.Mesh(panel, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, transparent: true, opacity: 0.86,
        side: THREE.DoubleSide, emissive: 0xfff3d6, emissiveIntensity: 0.35 }));
      mesh.position.z = 16;
      group.add(mesh);
      this.curtains.push({ geometry: panel, base: (panel.getAttribute('position').array as Float32Array).slice(), phase: this.curtains.length * 1.7 });
    }
    if (door !== undefined) {
      // 门洞镶一圈天蓝色的玻璃边。
      for (const [dx, dy, width, height] of [[-40, 48, 5, 96], [40, 48, 5, 96], [0, 96, 85, 5]] as const) {
        const edge = new THREE.Mesh(new THREE.BoxGeometry(width, height, 14), this.gloss(0x38c6f4, 0.05));
        edge.position.set(door + dx, dy, 5);
        group.add(edge);
      }
    }
    return group;
  }

  private addWall(wall: THREE.Group, position: THREE.Vector3, angle: number, normal: THREE.Vector3): void {
    wall.position.copy(position); wall.rotation.y = angle;
    this.scene.add(wall); this.walls.push({ object: wall, normal });
  }

  private buildBubbles(): void {
    const geometry = new THREE.SphereGeometry(1, 32, 20);
    for (let index = 0; index < 12; index += 1) {
      const mesh = new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ color: 0xcdefff, roughness: 0, clearcoat: 1, envMapIntensity: 2.4,
        transparent: true, opacity: 0.3, depthWrite: false }));
      mesh.scale.setScalar(5 + Math.random() * 9);
      mesh.position.set(gardenBounds.min.x + 30 + Math.random() * 340, floorY, gardenBounds.min.z + 30 + Math.random() * 340);
      this.scene.add(mesh);
      this.bubbles.push({ mesh, speed: 0.025 + Math.random() * 0.03, phase: Math.random() });
    }
  }
}
