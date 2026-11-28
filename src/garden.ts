import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { grassRelief, plaster, soil, stone, wood, type Surface } from './garden-textures';
import { HorizontalTiltShiftShader } from 'three/addons/shaders/HorizontalTiltShiftShader.js';
import { VerticalTiltShiftShader } from 'three/addons/shaders/VerticalTiltShiftShader.js';
import { CONFIG } from './mono/config';
import { gardenBounds, gardenDoor, gardenLevel, gardenObjects } from './world';

// 秘密花园的画面：一块悬在天上的箱庭。方块岛的切面露出一层层土和石头，岛上是一间朝镜头敞开的小屋，
// 暖色的阳光从西窗斜照进来，画面上下用移轴模糊，看起来像拍桌上的模型。规则见 docs/adr/0007-explorable-world.md。
// 球体的位置和物理仍由游戏计算，这里只负责把它们画成白色的大理石珠子。
export interface GardenBall { id: string; position: THREE.Vector3; local: boolean }

const floorY = gardenLevel * 40 + 20;
// 墙和围墙的碰撞体一样高、一样厚：四层方块高，一格厚。
const wallHeight = 160;
const thickness = 40;
const radius = CONFIG.playerRadius;
const west = gardenBounds.min.x - thickness, east = gardenBounds.max.x + thickness;
const north = gardenBounds.min.z - thickness, south = gardenBounds.max.z + thickness;
const center = new THREE.Vector3((west + east) / 2, floorY, (north + south) / 2);
const doorway = { from: gardenDoor.from * 40 - 20, to: gardenDoor.to * 40 + 20, height: 120 };
// 阳光前进的方向：从西南高处照下来，穿过西窗，在地上留下一块窗形的光斑。
const sunDirection = new THREE.Vector3(380, -440, -120).normalize();

const palette = {
  plaster: 0xf3e7d4, wood: 0x96603a, woodLight: 0xc48c58, grass: 0x6fbf47, leaves: 0x55b544, leavesLight: 0x82d25c,
  terracotta: 0xd2744a, soil: 0x5b3b27, butter: 0xf2cf72, sage: 0xa7c98a, stone: 0xd8cfc0,
};

interface Opening { kind: 'window' | 'door'; x: number; y: number; w: number; h: number }
interface WallPlan { position: THREE.Vector3; angle: number; normal: THREE.Vector3; length: number; openings: Opening[] }
interface Wall { full: THREE.Group; stub: THREE.Group; normal: THREE.Vector3 }

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function canvasTexture(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Garden textures require Canvas 2D');
  draw(context);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const softDot = (color: string): ((context: CanvasRenderingContext2D) => void) => (context) => {
  const gradient = context.createRadialGradient(32, 32, 0, 32, 32, 30);
  gradient.addColorStop(0, color); gradient.addColorStop(1, 'rgba(0,0,0,0)');
  context.fillStyle = gradient; context.fillRect(0, 0, 64, 64);
};

// 小屋里那条沙土小路经过的点：从门洞弯到窗边的坐台前。
const pathPoints = [[2540, -232], [2528, -160], [2470, -104], [2380, -70], [2300, -34], [2266, -22]]
  .map(([x, z]) => new THREE.Vector3(x, floorY, z));
const path = new THREE.CatmullRomCurve3(pathPoints, false, 'centripetal');

export class Garden {
  private readonly scene = new THREE.Scene();
  private readonly environment: THREE.WebGLRenderTarget;
  private readonly composer: EffectComposer;
  private readonly renderPass: RenderPass;
  private readonly tiltX: ShaderPass;
  private readonly tiltY: ShaderPass;
  private readonly occlusion: GTAOPass;
  private readonly size = new THREE.Vector2();
  // 每种材料的细纹理和用它们做的材质。灰泥墙的纹理坐标是世界单位，96 单位平铺一次。
  private readonly surfaces = { plaster: plaster(), wood: wood(), stone: stone(), soil: soil(), grass: grassRelief() };
  private readonly plasterMaterial = this.textured(palette.plaster, 0.92, this.surfaces.plaster, 0.8);
  private readonly woodMaterial = this.textured(palette.wood, 0.72, this.surfaces.wood, 0.9);
  private readonly lightWoodMaterial = this.textured(palette.woodLight, 0.62, this.surfaces.wood, 0.9);
  private readonly stoneMaterial = this.textured(0xd8d1c4, 0.88, this.surfaces.stone, 1);
  private readonly walls: Wall[] = [];
  private readonly posts: { full: THREE.Mesh; stub: THREE.Mesh; walls: number[] }[] = [];
  private readonly curtains: { geometry: THREE.BufferGeometry; base: Float32Array; phase: number }[] = [];
  private readonly clouds: { group: THREE.Group; speed: number }[] = [];
  private readonly balls = new Map<string, { ball: THREE.Mesh; shadow: THREE.Mesh; last: THREE.Vector3 }>();
  private readonly ballGeometry = new THREE.SphereGeometry(radius, 48, 32);
  private readonly shadowGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  private readonly marble: THREE.MeshPhysicalMaterial;
  private readonly shadowTexture: THREE.Texture;
  private readonly beam: THREE.Mesh;
  private readonly motes: THREE.Points;
  private readonly moteSeeds: Float32Array;
  private readonly beamCorners: THREE.Vector3[] = [];
  private readonly beamLength: number[] = [];
  private time = 0;

  public constructor(private readonly renderer: THREE.WebGLRenderer) {
    for (const texture of [this.surfaces.plaster.map, this.surfaces.plaster.normalMap]) texture.repeat.set(1 / 96, 1 / 96);
    this.surfaces.grass.repeat.set(5, 5);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const generator = new THREE.PMREMGenerator(renderer);
    this.environment = generator.fromScene(new RoomEnvironment(), 0.04);
    generator.dispose();
    renderer.setRenderTarget(null);
    this.scene.environment = this.environment.texture;
    this.scene.environmentIntensity = 0.32;
    this.scene.background = canvasTexture(4, 512, (context) => {
      const sky = context.createLinearGradient(0, 0, 0, 512);
      sky.addColorStop(0, '#86c8ef'); sky.addColorStop(0.5, '#cde7f3'); sky.addColorStop(1, '#fbe4cb');
      context.fillStyle = sky; context.fillRect(0, 0, 4, 512);
    });
    this.shadowTexture = canvasTexture(64, 64, softDot('rgba(70,52,30,0.6)'));
    // 大理石单独指定反射环境，比屋里其余东西反光更亮。
    this.marble = new THREE.MeshPhysicalMaterial({ map: this.marbleTexture(), roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05,
      envMap: this.environment.texture, envMapIntensity: 0.9 });

    this.scene.add(new THREE.HemisphereLight(0xcfe4ff, 0xcfb48c, 0.8));
    const sun = new THREE.DirectionalLight(0xffdca6, 3.6);
    sun.position.copy(center).addScaledVector(sunDirection, -700);
    sun.target.position.copy(center);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -380, right: 380, top: 380, bottom: -380, near: 100, far: 1500 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.6;
    this.scene.add(sun, sun.target);

    this.buildIsland();
    this.buildFloor();
    this.buildHouse();
    this.buildFurniture();
    this.buildKeepsakes();
    this.buildClouds();
    ({ beam: this.beam, motes: this.motes, seeds: this.moteSeeds } = this.buildSunlight());

    // 后期处理画在自己的缓冲里，画布本身的抗锯齿用不上，缓冲自己做 4 倍多重采样。
    const buffer = renderer.getDrawingBufferSize(new THREE.Vector2());
    this.composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(buffer.x, buffer.y, { type: THREE.HalfFloatType, samples: 4 }));
    this.renderPass = new RenderPass(this.scene, new THREE.OrthographicCamera());
    // 环境光遮蔽：墙角、接缝、物件和地面接触的地方暗下去。它用的镜头每一帧换成游戏的镜头，近远平面和游戏的一样。
    this.occlusion = new GTAOPass(this.scene, new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000), buffer.x, buffer.y);
    this.occlusion.updateGtaoMaterial({ radius: 18, distanceExponent: 1.3, thickness: 10, scale: 1.2, samples: 16 });
    this.occlusion.blendIntensity = 0.85;
    // 光柱、灰尘和球下的影子这些半透明的东西不参与遮蔽，否则它们后面会被算成一片暗。
    const occlusion = this.occlusion as unknown as { scene: THREE.Scene; _visibilityCache: THREE.Object3D[]; _overrideVisibility: () => void };
    occlusion._overrideVisibility = (): void => {
      occlusion.scene.traverse((object) => {
        const material = (object as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        const transparent = material !== undefined && !Array.isArray(material) && material.transparent;
        if (object.visible && ((object as THREE.Points).isPoints || transparent)) { object.visible = false; occlusion._visibilityCache.push(object); }
      });
    };
    this.tiltX = new ShaderPass(HorizontalTiltShiftShader);
    this.tiltY = new ShaderPass(VerticalTiltShiftShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.occlusion);
    this.composer.addPass(this.tiltX);
    this.composer.addPass(this.tiltY);
    this.composer.addPass(new OutputPass());
  }

  public render(camera: THREE.OrthographicCamera, balls: readonly GardenBall[], delta: number): void {
    this.time += delta;
    const toCamera = camera.getWorldDirection(new THREE.Vector3()).negate();
    // 朝向镜头的那几面墙切到齐膝高，像剖开的模型屋，屋里始终看得见。
    this.walls.forEach((wall) => {
      const shown = wall.normal.dot(toCamera) > 0.05;
      wall.full.visible = shown; wall.stub.visible = !shown;
    });
    for (const post of this.posts) {
      const shown = post.walls.some((index) => this.walls[index].full.visible);
      post.full.visible = shown; post.stub.visible = !shown;
    }
    this.beam.visible = this.motes.visible = this.walls[1].full.visible;
    this.animateCurtains();
    this.animateMotes();
    for (const cloud of this.clouds) {
      cloud.group.position.x += cloud.speed * delta;
      if (cloud.group.position.x > center.x + 760) cloud.group.position.x -= 1520;
    }
    this.placeBalls(balls);

    // 画面尺寸变了，后期处理用的缓冲一起变。
    const size = this.renderer.getSize(new THREE.Vector2());
    if (!size.equals(this.size)) {
      this.size.copy(size);
      this.composer.setPixelRatio(this.renderer.getPixelRatio());
      this.composer.setSize(size.x, size.y);
    }
    // 自己的球所在的那一条水平线最清楚，越往上下越模糊。
    const local = balls.find((ball) => ball.local);
    const focus = local ? (local.position.clone().project(camera).y + 1) / 2 : 0.5;
    this.tiltX.uniforms.h.value = 5 / Math.max(1, size.x);
    this.tiltY.uniforms.v.value = 5 / Math.max(1, size.y);
    this.tiltX.uniforms.r.value = this.tiltY.uniforms.r.value = THREE.MathUtils.clamp(focus, 0.15, 0.85);
    this.renderPass.camera = camera;
    this.occlusion.camera = camera;
    const toneMapping = this.renderer.toneMapping, exposure = this.renderer.toneMappingExposure;
    this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.composer.render(delta);
    this.renderer.toneMapping = toneMapping; this.renderer.toneMappingExposure = exposure;
  }

  public dispose(): void {
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
          (material as THREE.MeshStandardMaterial).map?.dispose();
          material.dispose();
        }
      }
    });
    this.ballGeometry.dispose(); this.shadowGeometry.dispose(); this.marble.map?.dispose(); this.marble.dispose();
    (this.scene.background as THREE.Texture).dispose();
    this.environment.dispose(); this.shadowTexture.dispose(); this.composer.dispose();
  }

  // 每颗球都是白色大理石：底色是白的，带几道灰色的纹。球往哪边滚，纹就往哪边转。
  private placeBalls(balls: readonly GardenBall[]): void {
    const seen = new Set<string>();
    for (const { id, position } of balls) {
      seen.add(id);
      let entry = this.balls.get(id);
      if (!entry) {
        const ball = new THREE.Mesh(this.ballGeometry, this.marble);
        ball.castShadow = ball.receiveShadow = true;
        let hash = 0;
        for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
        ball.rotation.set(hash % 7, hash % 11, hash % 13);
        const shadow = new THREE.Mesh(this.shadowGeometry, new THREE.MeshBasicMaterial({ map: this.shadowTexture, transparent: true, depthWrite: false }));
        this.scene.add(ball, shadow);
        entry = { ball, shadow, last: position.clone() };
        this.balls.set(id, entry);
      }
      const moved = position.clone().sub(entry.last).setY(0);
      if (moved.lengthSq() > 1e-6 && moved.length() < 80) {
        const axis = new THREE.Vector3(moved.z, 0, -moved.x).normalize();
        entry.ball.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, moved.length() / radius));
      }
      entry.last.copy(position);
      entry.ball.position.copy(position);
      const onSeat = position.x < gardenBounds.min.x + 44 && position.z > gardenBounds.min.z + 70 && position.z < gardenBounds.min.z + 290;
      const ground = floorY + (onSeat ? 40 : 0);
      const lift = Math.max(0, position.y - radius - ground);
      entry.shadow.position.set(position.x, ground + 0.6, position.z);
      entry.shadow.scale.setScalar(44 + lift * 0.2);
      (entry.shadow.material as THREE.MeshBasicMaterial).opacity = THREE.MathUtils.clamp(0.6 - lift / 200, 0.1, 0.6);
    }
    for (const [id, entry] of this.balls) if (!seen.has(id)) {
      this.scene.remove(entry.ball, entry.shadow);
      (entry.shadow.material as THREE.Material).dispose();
      this.balls.delete(id);
    }
  }

  private animateCurtains(): void {
    for (const curtain of this.curtains) {
      const position = curtain.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let index = 0; index < position.count; index += 1) {
        const x = curtain.base[index * 3], y = curtain.base[index * 3 + 1];
        const hang = THREE.MathUtils.clamp((curtain.base[1] - y) / 90, 0, 1);
        position.setZ(index, curtain.base[index * 3 + 2] + Math.sin(x * 0.45 + curtain.phase) * 2.6
          + Math.sin(this.time * 0.7 + curtain.phase * 2 + y * 0.03) * 3.2 * hang);
      }
      position.needsUpdate = true;
      curtain.geometry.computeVertexNormals();
    }
  }

  // 光柱里飘着的灰尘：每一粒在光柱里有固定的位置，慢慢往上飘，再从底下出来。
  private animateMotes(): void {
    const position = this.motes.geometry.getAttribute('position') as THREE.BufferAttribute;
    const [a, b, , d] = this.beamCorners;
    const across = b.clone().sub(a), up = d.clone().sub(a);
    for (let index = 0; index < position.count; index += 1) {
      const [u, v, s, phase] = this.moteSeeds.subarray(index * 4, index * 4 + 4);
      const rise = (v + this.time * 0.012 + phase) % 1;
      const point = a.clone().addScaledVector(across, u + Math.sin(this.time * 0.3 + phase * 9) * 0.02).addScaledVector(up, rise)
        .addScaledVector(sunDirection, s * THREE.MathUtils.lerp(this.beamLength[0], this.beamLength[3], rise));
      position.setXYZ(index, point.x, point.y, point.z);
    }
    position.needsUpdate = true;
  }

  private marbleTexture(): THREE.CanvasTexture {
    const random = seeded(7);
    const texture = canvasTexture(1024, 512, (context) => {
      context.fillStyle = '#f7f5f0'; context.fillRect(0, 0, 1024, 512);
      for (let index = 0; index < 50; index += 1) {
        const x = random() * 1024, y = random() * 512, size = 40 + random() * 120;
        const cloudy = context.createRadialGradient(x, y, 0, x, y, size);
        cloudy.addColorStop(0, 'rgba(226,223,216,0.4)'); cloudy.addColorStop(1, 'rgba(226,223,216,0)');
        context.fillStyle = cloudy; context.fillRect(x - size, y - size, size * 2, size * 2);
      }
      const vein = (x: number, y: number, angle: number, steps: number, width: number): void => {
        const points: [number, number][] = [[x, y]];
        for (let step = 0; step < steps; step += 1) {
          angle += (random() - 0.5) * 0.7;
          x += Math.cos(angle) * (8 + random() * 8); y += Math.sin(angle) * (5 + random() * 6);
          points.push([x, y]);
          if (random() < 0.06 && width > 0.8) vein(x, y, angle + (random() - 0.5) * 2, 8 + random() * 14, width * 0.6);
        }
        // 纹路在左右接缝处接上：同一条纹往左右各平移一整圈再画一次。
        for (const shift of [-1024, 0, 1024]) {
          for (const [lineWidth, color] of [[width * 5, 'rgba(160,163,172,0.1)'], [width, 'rgba(112,117,130,0.5)']] as const) {
            context.lineWidth = lineWidth; context.strokeStyle = color; context.lineCap = 'round'; context.lineJoin = 'round';
            context.beginPath();
            points.forEach(([px, py], index) => (index ? context.lineTo(px + shift, py) : context.moveTo(px + shift, py)));
            context.stroke();
          }
        }
      };
      for (let index = 0; index < 9; index += 1) vein(random() * 1024, 80 + random() * 352, (random() - 0.5) * 1.2, 40 + random() * 40, 1 + random() * 1.4);
    });
    texture.wrapS = THREE.RepeatWrapping;
    return texture;
  }

  private textured(color: number, roughness: number, surface: Surface, bump: number): THREE.MeshStandardMaterial {
    return new THREE.MeshStandardMaterial({ color, roughness, map: surface.map, normalMap: surface.normalMap, normalScale: new THREE.Vector2(bump, bump) });
  }

  private standard(color: number, roughness = 0.8, map?: THREE.Texture): THREE.MeshStandardMaterial {
    const material = new THREE.MeshStandardMaterial({ color, roughness });
    if (map) material.map = map;
    return material;
  }

  private add<T extends THREE.Mesh>(mesh: T, x: number, y: number, z: number, shadows = true, parent: THREE.Object3D = this.scene): T {
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = shadows;
    parent.add(mesh);
    return mesh;
  }

  // 岛：最上面一圈草皮，下面一层层往里收的土和石头。门洞外的那一格是空的，从门洞走出去就掉进天空。
  private buildIsland(): void {
    // 土层带分层、小石子、细根和裂缝的凹凸；往下几层越来越像石头。
    const layered = (color: number): THREE.Material => this.textured(color, 0.95, this.surfaces.soil, 1.1);
    // 草皮和第一层土在门洞外缺一格。
    const notched = (height: number, top: number, overhang: number, material: THREE.Material): void => {
      const pieces = [[west - overhang, east + overhang, north + thickness, south + overhang],
        [west - overhang, doorway.from, north - overhang, north + thickness], [doorway.to, east + overhang, north - overhang, north + thickness]];
      for (const [x0, x1, z0, z1] of pieces) {
        this.add(new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, height, z1 - z0), material), (x0 + x1) / 2, top - height / 2, (z0 + z1) / 2);
      }
    };
    notched(8, floorY - 0.3, 6, this.standard(palette.grass, 0.7));
    notched(64, floorY - 8, 0, layered(0x8a5b3b));
    let top = floorY - 72;
    const tiers = [[440, 54, 450, 6, -4, 0x7b5236], [370, 50, 380, -8, 6, 0x6f4e38], [280, 46, 290, 4, -6, 0x75614f],
      [180, 42, 190, -6, 4, 0x7e7366], [90, 36, 96, 2, 2, 0x8b8379], [36, 26, 40, 0, 0, 0x948d84]] as const;
    for (const [width, height, depth, dx, dz, color] of tiers) {
      // 下面几层的边角是圆过的，亮面能抓住光。
      this.add(new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 3, Math.min(6, height / 4)), layered(color)), center.x + dx, top - height / 2, center.z + dz);
      top -= height;
    }
    // 几根从土层底下垂出来的根。
    const root = this.standard(0x4a2f1f, 0.9);
    const random = seeded(11);
    // 根挂在第一层土比第二层多出来的那一圈边上，东边和南边朝着默认镜头。
    for (const [x, z] of [[east - 6, 40], [east - 8, -120], [2330, south - 8], [2520, south - 10], [east - 6, 150]]) {
      const points = [new THREE.Vector3(x, floorY - 70, z)];
      for (let step = 1; step < 5; step += 1) points.push(new THREE.Vector3(x + (random() - 0.5) * 14, floorY - 70 - step * (10 + random() * 8), z + (random() - 0.5) * 14));
      this.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 16, 1.6, 6), root), 0, 0, 0, false);
    }
  }

  // 草地：按方块的格子有一点深浅不同，中间一条沙土小路，零星几朵小白花，墙根略暗。
  private buildFloor(): void {
    const { min } = gardenBounds;
    const size = 1024, scale = size / 400;
    const at = (point: THREE.Vector3): [number, number] => [(point.x - min.x) * scale, (point.z - min.z) * scale];
    const samples = path.getSpacedPoints(80).map(at);
    const random = seeded(5);
    const map = canvasTexture(size, size, (context) => {
      context.fillStyle = '#7bc64f'; context.fillRect(0, 0, size, size);
      for (let gx = 0; gx < 10; gx += 1) for (let gz = 0; gz < 10; gz += 1) {
        context.fillStyle = random() < 0.5 ? `rgba(255,255,220,${random() * 0.06})` : `rgba(20,60,10,${random() * 0.06})`;
        context.fillRect(gx * size / 10, gz * size / 10, size / 10, size / 10);
      }
      for (let index = 0; index < 70; index += 1) {
        const x = random() * size, y = random() * size, blot = 40 + random() * 90;
        const gradient = context.createRadialGradient(x, y, 0, x, y, blot);
        gradient.addColorStop(0, random() < 0.5 ? 'rgba(170,225,110,0.22)' : 'rgba(50,120,40,0.18)'); gradient.addColorStop(1, 'rgba(0,0,0,0)');
        context.fillStyle = gradient; context.fillRect(x - blot, y - blot, blot * 2, blot * 2);
      }
      context.lineWidth = 1.4;
      for (let index = 0; index < 2600; index += 1) {
        const x = random() * size, y = random() * size, length = 4 + random() * 7;
        context.strokeStyle = `hsla(${96 + random() * 24}, 55%, ${random() < 0.5 ? 34 : 62}%, 0.35)`;
        context.beginPath(); context.moveTo(x, y); context.lineTo(x + (random() - 0.5) * 4, y - length); context.stroke();
      }
      const stroke = (width: number, color: string, blur: number): void => {
        context.filter = `blur(${blur}px)`; context.lineWidth = width; context.strokeStyle = color; context.lineCap = 'round'; context.lineJoin = 'round';
        context.beginPath(); samples.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y))); context.stroke();
        context.filter = 'none';
      };
      stroke(96, 'rgba(150,120,60,0.55)', 4);
      stroke(80, '#ead292', 1.5);
      for (let index = 0; index < 420; index += 1) {
        const [x, y] = samples[Math.floor(random() * samples.length)];
        context.fillStyle = random() < 0.5 ? 'rgba(190,150,85,0.5)' : 'rgba(255,245,215,0.6)';
        context.beginPath(); context.arc(x + (random() - 0.5) * 66, y + (random() - 0.5) * 66, 1 + random() * 2.2, 0, Math.PI * 2); context.fill();
      }
      for (let index = 0; index < 46; index += 1) {
        const x = 30 + random() * (size - 60), y = 30 + random() * (size - 60);
        if (samples.some(([px, py]) => Math.hypot(px - x, py - y) < 70)) continue;
        context.fillStyle = 'rgba(255,255,250,0.95)';
        for (let petal = 0; petal < 5; petal += 1) {
          const angle = petal / 5 * Math.PI * 2;
          context.beginPath(); context.arc(x + Math.cos(angle) * 4.2, y + Math.sin(angle) * 4.2, 3.2, 0, Math.PI * 2); context.fill();
        }
        context.fillStyle = '#f4c542'; context.beginPath(); context.arc(x, y, 2.4, 0, Math.PI * 2); context.fill();
      }
      for (const [x0, y0, x1, y1] of [[0, 0, 60, 0], [0, 0, 0, 60], [0, size, 0, size - 60], [size, 0, size - 60, 0]]) {
        const edge = context.createLinearGradient(x0, y0, x1, y1);
        edge.addColorStop(0, 'rgba(30,55,20,0.38)'); edge.addColorStop(1, 'rgba(30,55,20,0)');
        context.fillStyle = edge; context.fillRect(0, 0, size, size);
      }
    });
    // 草地带一根根草叶的凹凸，比画上去的草细得多，侧光下有起伏。
    const grass = this.standard(0xffffff, 0.78, map);
    grass.normalMap = this.surfaces.grass; grass.normalScale.set(0.9, 0.9);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400).rotateX(-Math.PI / 2), grass);
    this.add(floor, gardenBounds.getCenter(new THREE.Vector3()).x, floorY, gardenBounds.getCenter(new THREE.Vector3()).z).castShadow = false;
    // 小路两边几块扁圆的石头。
    const pebble = new THREE.SphereGeometry(1, 16, 10);
    path.getSpacedPoints(9).slice(1, -1).forEach((point, index) => {
      const side = index % 2 ? 1 : -1;
      const tangent = path.getTangentAt((index + 1) / 9).setY(0).normalize();
      const offset = new THREE.Vector3(-tangent.z, 0, tangent.x).multiplyScalar(side * (38 + random() * 6));
      const stone = this.add(new THREE.Mesh(pebble, this.standard(palette.stone, 0.6)), point.x + offset.x, floorY + 1.2, point.z + offset.z);
      stone.scale.set(6 + random() * 4, 2.6, 5 + random() * 3); stone.rotation.y = random() * Math.PI;
    });
  }

  // 小屋：四面墙，北墙有门洞和一扇窗，西墙在坐台上方开一扇宽窗，东墙和南墙各一扇小窗。木头的墙帽、窗框和墙角柱。
  private buildHouse(): void {
    const plans: WallPlan[] = [
      { position: new THREE.Vector3(west, floorY, north), angle: 0, normal: new THREE.Vector3(0, 0, 1), length: east - west,
        openings: [{ kind: 'window', x: 70, y: 52, w: 112, h: 72 },
          { kind: 'door', x: doorway.from - west, y: 0, w: doorway.to - doorway.from, h: doorway.height }] },
      { position: new THREE.Vector3(west, floorY, south - thickness), angle: Math.PI / 2, normal: new THREE.Vector3(1, 0, 0), length: south - north - thickness * 2,
        openings: [{ kind: 'window', x: 135, y: 56, w: 170, h: 72 }] },
      { position: new THREE.Vector3(east, floorY, south), angle: Math.PI, normal: new THREE.Vector3(0, 0, -1), length: east - west,
        openings: [{ kind: 'window', x: 195, y: 60, w: 90, h: 64 }] },
      { position: new THREE.Vector3(east, floorY, north + thickness), angle: -Math.PI / 2, normal: new THREE.Vector3(-1, 0, 0), length: south - north - thickness * 2,
        openings: [{ kind: 'window', x: 170, y: 60, w: 100, h: 64 }] },
    ];
    for (const plan of plans) this.walls.push(this.buildWall(plan));
    const wood = this.woodMaterial;
    const cornerWalls = [[west, north, 0, 1], [east, north, 0, 3], [west, south, 2, 1], [east, south, 2, 3]] as const;
    for (const [x, z, first, second] of cornerWalls) {
      const px = x === west ? x + thickness / 2 : x - thickness / 2, pz = z === north ? z + thickness / 2 : z - thickness / 2;
      const full = this.add(new THREE.Mesh(new RoundedBoxGeometry(48, wallHeight + 12, 48, 2, 3), wood), px, floorY + (wallHeight + 12) / 2, pz);
      const stub = this.add(new THREE.Mesh(new RoundedBoxGeometry(48, 22, 48, 2, 3), wood), px, floorY + 11, pz);
      this.posts.push({ full, stub, walls: [first, second] });
    }
  }

  private buildWall({ position, angle, normal, length, openings }: WallPlan): Wall {
    const plaster = this.plasterMaterial, wood = this.woodMaterial, light = this.lightWoodMaterial;
    const cut = this.standard(0xd9c6aa, 0.95);
    const full = new THREE.Group(), stub = new THREE.Group();
    for (const group of [full, stub]) { group.position.copy(position); group.rotation.y = angle; this.scene.add(group); }
    // 墙在本地 XY 平面里，x 沿墙走，y 朝上；本地 z 从 0 到 40 是墙的厚度，40 那一面朝屋里。
    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    for (const opening of openings.filter(({ kind }) => kind === 'door')) {
      shape.lineTo(opening.x, 0); shape.lineTo(opening.x, opening.h); shape.lineTo(opening.x + opening.w, opening.h); shape.lineTo(opening.x + opening.w, 0);
    }
    shape.lineTo(length, 0); shape.lineTo(length, wallHeight); shape.lineTo(0, wallHeight); shape.closePath();
    for (const { x, y, w, h } of openings.filter(({ kind }) => kind === 'window')) {
      const hole = new THREE.Path(); hole.moveTo(x, y); hole.lineTo(x, y + h); hole.lineTo(x + w, y + h); hole.lineTo(x + w, y); hole.closePath();
      shape.holes.push(hole);
    }
    const body = new THREE.ExtrudeGeometry(shape, { depth: thickness - 4, bevelEnabled: true, bevelThickness: 2, bevelSize: 1.5, bevelSegments: 2 });
    this.add(new THREE.Mesh(body, plaster), 0, 0, 2, true, full);
    this.add(new THREE.Mesh(new RoundedBoxGeometry(length + 6, 10, thickness + 8, 2, 2), wood), length / 2, wallHeight + 5, thickness / 2, true, full);
    // 墙根一排大小不一的圆石头，门洞那一段空着。
    const doors = openings.filter(({ kind }) => kind === 'door');
    const random = seeded(Math.round(length * 7 + position.x + position.z));
    const stones: THREE.Matrix4[] = [];
    for (let x = 6; x < length - 6;) {
      const size = 16 + random() * 14;
      if (!doors.some((door) => x + size > door.x - 4 && x < door.x + door.w + 4)) {
        stones.push(new THREE.Matrix4().compose(new THREE.Vector3(x + size / 2, 6 + random() * 3, thickness + 3 + random() * 2),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, (random() - 0.5) * 0.2)), new THREE.Vector3(size, 11 + random() * 9, 9 + random() * 4)));
      }
      x += size + 1.5;
    }
    const band = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 2, 0.22), this.stoneMaterial, stones.length);
    const tint = new THREE.Color();
    stones.forEach((matrix, index) => { band.setMatrixAt(index, matrix); band.setColorAt(index, tint.setHSL(0.09, 0.08, 0.72 + random() * 0.16)); });
    band.castShadow = band.receiveShadow = true;
    full.add(band);
    for (const { kind, x, y, w, h } of openings) {
      const frame = 7, mid = thickness / 2;
      this.add(new THREE.Mesh(new RoundedBoxGeometry(frame, h + frame * 2, thickness + 6, 1, 1.5), wood), x - frame / 2, y + h / 2, mid, true, full);
      this.add(new THREE.Mesh(new RoundedBoxGeometry(frame, h + frame * 2, thickness + 6, 1, 1.5), wood), x + w + frame / 2, y + h / 2, mid, true, full);
      this.add(new THREE.Mesh(new RoundedBoxGeometry(w + frame * 2, frame, thickness + 6, 1, 1.5), wood), x + w / 2, y + h + frame / 2, mid, true, full);
      if (kind === 'door') continue;
      this.add(new THREE.Mesh(new RoundedBoxGeometry(w + 22, 7, thickness + 16, 1, 2), light), x + w / 2, y - 3.5, mid + 5, true, full);
      this.add(new THREE.Mesh(new THREE.BoxGeometry(4, h, 4), light), x + w / 2, y + h / 2, mid, true, full);
      this.add(new THREE.Mesh(new THREE.BoxGeometry(w, 4, 4), light), x + w / 2, y + h / 2, mid, true, full);
      this.addCurtains(full, x, y, w, h);
    }
    // 切开的矮墙：只到齐膝高，切面颜色深一点；门洞的位置照样空着。
    const gaps = openings.filter(({ kind }) => kind === 'door').map(({ x, w }) => [x, x + w]).sort((a, b) => a[0] - b[0]);
    let start = 0;
    for (const [from, to] of [...gaps, [length, length]]) {
      if (from - start > 1) {
        const materials = [plaster, plaster, cut, plaster, plaster, plaster];
        this.add(new THREE.Mesh(new THREE.BoxGeometry(from - start, 18, thickness), materials), (start + from) / 2, 9, thickness / 2, true, stub);
      }
      start = to;
    }
    return { full, stub, normal };
  }

  // 窗帘：窗两边各一幅红白格子布，挂在一根木杆上，下摆轻轻地晃。
  private addCurtains(parent: THREE.Group, x: number, y: number, w: number, h: number): void {
    const gingham = canvasTexture(64, 64, (context) => {
      context.fillStyle = '#fbf4e8'; context.fillRect(0, 0, 64, 64);
      context.fillStyle = 'rgba(214,92,80,0.42)';
      context.fillRect(0, 0, 64, 32); context.fillRect(0, 0, 32, 64);
    });
    gingham.wrapS = gingham.wrapT = THREE.RepeatWrapping;
    gingham.magFilter = THREE.NearestFilter;
    // 布挂在窗台外面一点，晃起来也碰不到窗台。一组红白格是 16 单位见方。
    const top = y + h + 16, width = Math.min(46, w * 0.34), height = h + 34, depth = thickness + 18;
    gingham.repeat.set(width / 16, height / 16);
    const material = new THREE.MeshStandardMaterial({ map: gingham, roughness: 0.95, side: THREE.DoubleSide });
    const rod = this.add(new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, w + 46, 12).rotateZ(Math.PI / 2), this.standard(palette.wood, 0.5)),
      x + w / 2, top, depth, true, parent);
    rod.castShadow = true;
    for (const side of [0, 1]) {
      const panel = new THREE.PlaneGeometry(width, height, 12, 10);
      panel.translate(side ? x + w + 12 - width / 2 : x - 12 + width / 2, top - height / 2, depth);
      const mesh = this.add(new THREE.Mesh(panel, material), 0, 0, 0, true, parent);
      mesh.castShadow = true;
      this.curtains.push({ geometry: panel, base: (panel.getAttribute('position').array as Float32Array).slice(), phase: this.curtains.length * 1.7 });
    }
  }

  // 西窗下的木头坐台和两只垫子，西北角一盆小树，墙根几丛草和小白花。
  private buildFurniture(): void {
    const bench = this.add(new THREE.Mesh(new RoundedBoxGeometry(40, 40, 200, 2, 3), this.lightWoodMaterial), west + thickness + 20, floorY + 20, -40);
    bench.receiveShadow = true;
    for (const [offset, color] of [[-50, palette.butter], [48, palette.sage]] as const) {
      this.add(new THREE.Mesh(new RoundedBoxGeometry(32, 7, 88, 3, 3), this.standard(color, 0.9)), west + thickness + 20, floorY + 43, -40 + offset);
    }
    const potX = west + thickness + 20, potZ = north + thickness + 20;
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(17, 13, 32, 28), this.standard(palette.terracotta, 0.7)), potX, floorY + 16, potZ);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(19.5, 19.5, 7, 28), this.standard(palette.terracotta, 0.6)), potX, floorY + 33, potZ);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(16.5, 16.5, 1, 24), this.standard(palette.soil, 1)), potX, floorY + 36.2, potZ);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.6, 50, 10), this.standard(0x7a4a2a, 0.8)), potX, floorY + 61, potZ);
    const leaves = (color: number): THREE.MeshPhysicalMaterial => new THREE.MeshPhysicalMaterial({ color, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.4 });
    for (const [dx, dy, dz, size, color] of [[0, 94, 0, 24, palette.leaves], [-13, 82, 11, 16, palette.leavesLight],
      [14, 86, -6, 17, palette.leaves], [4, 111, 5, 15, palette.leavesLight]] as const) {
      this.add(new THREE.Mesh(new THREE.SphereGeometry(size, 28, 18), leaves(color)), potX + dx, floorY + dy, potZ + dz);
    }
    // 草丛：每丛五到七片细长的叶子，向外散开。
    const random = seeded(9);
    const blade = new THREE.ConeGeometry(2.4, 1, 5).translate(0, 0.5, 0);
    const tufts = [[2604, -200], [2590, -176], [2604, 160], [2568, 166], [2470, 166], [2316, 166], [2240, 140], [2236, 100],
      [2470, -204], [2600, 40], [2420, 40], [2330, -170]];
    // 再撒一百多丛矮小的草，避开小路、坐台和花盆，让草地近看也是一根根的。
    const route = path.getSpacedPoints(60);
    for (let attempt = 0; tufts.length < 130 && attempt < 2000; attempt += 1) {
      const x = gardenBounds.min.x + 8 + random() * 384, z = gardenBounds.min.z + 8 + random() * 384;
      const blocked = route.some((point) => Math.hypot(point.x - x, point.z - z) < 42) || (x < west + thickness + 46 && z > -150 && z < 70)
        || Math.hypot(x - (west + thickness + 20), z - (north + thickness + 20)) < 30;
      if (!blocked) tufts.push([x, z]);
    }
    const count = tufts.length * 7;
    const grass = new THREE.InstancedMesh(blade, new THREE.MeshStandardMaterial({ roughness: 0.55 }), count);
    const matrix = new THREE.Matrix4(), color = new THREE.Color();
    let index = 0;
    for (const [x, z] of tufts) for (let leaf = 0; leaf < 7; leaf += 1) {
      const angle = leaf / 7 * Math.PI * 2 + random(), lean = leaf === 0 ? 0.05 : 0.35 + random() * 0.3;
      matrix.compose(new THREE.Vector3(x + Math.cos(angle) * 3, floorY, z + Math.sin(angle) * 3),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.sin(angle) * lean, 0, -Math.cos(angle) * lean)),
        // 前十二丛是墙根和角上的大草丛，后面撒开的小草只有一半高、细一些。
        index >= 84 ? new THREE.Vector3(0.7, 6 + random() * 6, 0.7) : new THREE.Vector3(1, 14 + random() * 12, 1));
      grass.setMatrixAt(index, matrix);
      grass.setColorAt(index, color.setHSL(0.27 + random() * 0.05, 0.55, 0.38 + random() * 0.14));
      index += 1;
    }
    grass.castShadow = grass.receiveShadow = true;
    this.scene.add(grass);
    // 小白花：一根细茎，一圈白花瓣，黄色的花心。
    const petal = new THREE.SphereGeometry(1, 10, 6), stem = new THREE.CylinderGeometry(0.6, 0.6, 1, 5).translate(0, 0.5, 0);
    const white = this.standard(0xfffdf6, 0.6), yellow = this.standard(0xf3c33e, 0.5), green = this.standard(0x4f9a38, 0.7);
    for (const [x, z] of [[2596, -150], [2612, 120], [2540, 170], [2440, 160], [2250, 120], [2580, 60], [2610, -60], [2360, -195]]) {
      const height = 8 + random() * 6;
      this.add(new THREE.Mesh(stem, green), x, floorY, z, false).scale.y = height;
      for (let leaf = 0; leaf < 6; leaf += 1) {
        const angle = leaf / 6 * Math.PI * 2;
        const piece = this.add(new THREE.Mesh(petal, white), x + Math.cos(angle) * 3.2, floorY + height, z + Math.sin(angle) * 3.2, false);
        piece.scale.set(2.6, 0.9, 1.3); piece.rotation.y = -angle;
      }
      this.add(new THREE.Mesh(petal, yellow), x, floorY + height + 0.6, z, false).scale.setScalar(1.8);
    }
  }

  // 放秘密的三样东西：坐台上一封盖着红蜡封的信，东墙边小木架上摊开的留言本，花盆旁边一只包着铜边的木盒子。
  private buildKeepsakes(): void {
    const paper = this.standard(0xfbf5e8, 0.85), wax = new THREE.MeshPhysicalMaterial({ color: 0xb3352b, roughness: 0.35, clearcoat: 0.6 });
    const brass = new THREE.MeshStandardMaterial({ color: 0xc89b4a, roughness: 0.35, metalness: 0.8 });
    const { letter, guestbook, memories } = gardenObjects;
    // 信：一只平放的信封，封口一道折痕，中间一枚蜡封。
    const envelope = this.add(new THREE.Mesh(new RoundedBoxGeometry(30, 1.6, 20, 1, 0.6), paper), letter.x, floorY + 40.8, letter.z);
    envelope.rotation.y = 0.25;
    const flap = this.add(new THREE.Mesh(new THREE.ConeGeometry(15, 1, 3).rotateX(Math.PI / 2).rotateZ(Math.PI / 2), this.standard(0xf1e7d2, 0.85)), 0, 1.2, -4, false, envelope);
    flap.scale.set(1, 0.5, 0.62);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 1.4, 20), wax), 0, 1.4, 1, false, envelope);
    // 留言本：一根木柱撑着一块斜板，上面摊开一本书，两页微微翘起。
    const stand = new THREE.Group(); stand.position.set(guestbook.x, floorY, guestbook.z); stand.rotation.y = -Math.PI / 2; this.scene.add(stand);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 30, 12), this.woodMaterial), 0, 15, 0, true, stand);
    this.add(new THREE.Mesh(new THREE.CylinderGeometry(9, 10, 3, 16), this.woodMaterial), 0, 1.5, 0, true, stand);
    const board = this.add(new THREE.Mesh(new RoundedBoxGeometry(30, 2.4, 22, 1, 1), this.lightWoodMaterial), 0, 31, 0, true, stand);
    board.rotation.x = 0.35;
    for (const side of [-1, 1]) {
      const page = this.add(new THREE.Mesh(new RoundedBoxGeometry(13, 1.2, 18, 1, 0.5), paper), side * 6.8, 1.6, 0, true, board);
      page.rotation.z = side * -0.12;
    }
    this.add(new THREE.Mesh(new THREE.BoxGeometry(1, 1.4, 18), this.standard(0x8a3b2e, 0.6)), 0, 1.6, 0, false, board);
    // 回忆：一只木盒子，两道铜边和一把小铜锁。
    const box = this.add(new THREE.Mesh(new RoundedBoxGeometry(34, 20, 24, 2, 2), this.woodMaterial), memories.x, floorY + 10, memories.z);
    box.rotation.y = 0.4;
    this.add(new THREE.Mesh(new RoundedBoxGeometry(35, 6, 25, 1, 1.5), this.lightWoodMaterial), 0, 9, 0, true, box);
    for (const x of [-11, 11]) this.add(new THREE.Mesh(new THREE.BoxGeometry(2.4, 21, 24.6), brass), x, 0.5, 0, false, box);
    this.add(new THREE.Mesh(new RoundedBoxGeometry(5, 6, 1.6, 1, 0.6), brass), 0, 4, 12.6, false, box);
  }

  // 岛底下和四周飘着的几朵棉花一样的云，慢慢往东漂。
  private buildClouds(): void {
    const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, emissive: 0xfff3e2, emissiveIntensity: 0.4 });
    const puff = new THREE.SphereGeometry(1, 24, 16);
    const random = seeded(13);
    for (const [x, y, z] of [[-430, -250, 170], [380, -330, -260], [120, -520, 360], [-280, -610, -320], [540, -170, 300], [-600, -110, -140], [300, -720, 60]]) {
      const group = new THREE.Group();
      const count = 4 + Math.floor(random() * 4);
      for (let index = 0; index < count; index += 1) {
        const size = 26 + random() * 34;
        const ball = new THREE.Mesh(puff, material);
        ball.position.set((index - count / 2) * 30 + random() * 12, random() * 14, (random() - 0.5) * 50);
        ball.scale.set(size, size * 0.78, size);
        group.add(ball);
      }
      group.position.set(center.x + x, floorY + y, center.z + z);
      this.scene.add(group);
      this.clouds.push({ group, speed: 4 + random() * 5 });
    }
  }

  // 西窗照进来的光柱：从窗洞沿阳光的方向伸到地上，越往下越淡；里面飘着一些亮的灰尘。
  private buildSunlight(): { beam: THREE.Mesh; motes: THREE.Points; seeds: Float32Array } {
    // 西窗在西墙本地 x 135 到 305、高 56 到 128 的地方；西墙的本地 x 从南往北数。
    const opening = { z0: south - thickness - 135, z1: south - thickness - 305, y0: floorY + 56, y1: floorY + 128 };
    const x = west + thickness;
    const corners = [new THREE.Vector3(x, opening.y0, opening.z0), new THREE.Vector3(x, opening.y0, opening.z1),
      new THREE.Vector3(x, opening.y1, opening.z1), new THREE.Vector3(x, opening.y1, opening.z0)];
    this.beamCorners.push(...corners);
    const lengths = corners.map((corner) => (corner.y - floorY) / -sunDirection.y);
    this.beamLength.push(...lengths);
    const ends = corners.map((corner, index) => corner.clone().addScaledVector(sunDirection, lengths[index]));
    const vertices = [...corners, ...ends];
    const positions = vertices.flatMap((point) => point.toArray());
    const colors = vertices.flatMap((_, index) => [1, 1, 1, index < 4 ? 1 : 0.12]);
    // 只画四个侧面：底面和地面重合，地上的光斑由真正的阴影画出来。
    const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geometry.setIndex(faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d]));
    const beam = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0xffe9bd, transparent: true, opacity: 0.14, vertexColors: true,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.scene.add(beam);
    const random = seeded(17);
    const seeds = new Float32Array(56 * 4).map(() => random());
    const points = new THREE.BufferGeometry();
    points.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(56 * 3), 3));
    const dot = canvasTexture(64, 64, softDot('rgba(255,248,220,1)'));
    const motes = new THREE.Points(points, new THREE.PointsMaterial({ map: dot, size: 4 * this.renderer.getPixelRatio(), transparent: true,
      opacity: 0.75, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false }));
    motes.frustumCulled = false;
    this.scene.add(motes);
    return { beam, motes, seeds };
  }
}
