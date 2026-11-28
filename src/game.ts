import * as THREE from 'three';
import { PresenceClient } from './presence';
import { fixedStep, playerRadius, spawn } from './sceneConfig';
import type { AvatarState, DoorGraphics } from './types';
import type { Segment } from './mono/blocks';
import { CONFIG, VIEWPORT, controlModeOrder, movementDirection, type WasdOrientation } from './mono/config';
import { VisualBuilder } from './mono/objects';
import { doorGraphics } from './mono/door-graphics';
import { MonoRenderer, type RenderPass } from './mono/renderer';
import { HeightLine } from './mono/height-line';
import { PhysicsEngine, PlayerState, physicsReady } from './mono/physics';
import { SafetyNavigationGraph, navigationForce } from './mono/navigation';
import { MobileControls } from './mono/mobile';
import { ControlPreview } from './mono/control-preview';
import { ControlTutorial } from './mono/control-tutorial';
import { NavigationRipple } from './mono/navigation-ripple';
import { CanvasNavigation, type ViewGesture } from './mono/canvas-navigation';
import { PageCard } from './mono/page-card';
import { SpeechBubbles } from './speech';
import { speechRange } from './presence-rules';
import { checkpoints, darkRoute, fallLimit, gardenArrival, gardenFloor, gardenLevel, gardenSeat, inGarden, loopArrival, loopsToStart, mechanisms, portals,
  cardHeight, cardWidth, pageRooms, roomAt, roomBlocks, solidBlocks, summit, walkableBlocks, wellCenter, zoneEntry,
  type Mechanism, type PageRoom, type Portal } from './world';
import pairSymbol from './mono/icons/pair-symbol.svg?raw';
import { Garden } from './garden';
import { GardenSecrets } from './garden-secrets';
import { hasKey, showKeyInHeader } from './key';
import { SummitKey } from './summit';
import type { CheckpointMarker } from './mono/objects';
import keyholeSymbol from './mono/icons/keyhole-symbol.svg?raw';

type KeyName = 'w' | 'a' | 's' | 'd' | 'q' | 'e' | 'r' | ' ';
type Colliders = ReturnType<PhysicsEngine['addBlocks']>;
interface RemoteAvatar { target: AvatarState; object: THREE.Group; heightLine: HeightLine }
// 一扇门的运行状态。gates 和 leaves 的第 0 项在门前的房间里，第 1 项在门后的房间里。
// seen 是门前那一份显出来了多少：暗路两头的门平时是 0，球走到跟前时从地面长出来；其他门一直是 1。
interface DoorState {
  portal: Portal; gates: THREE.Group[]; leaves: THREE.Object3D[];
  tangent: THREE.Vector3; facing: number; open: number; swing: number; solid: Colliders | undefined; leafSolid: Colliders; seen: number;
}
// 透过一扇开着的门看到另一个房间：planes 围出视线能到的楔形，offset 是把那个房间画到门后所用的平移。
// threshold 是门所在的平面，门后一侧为正。
interface DoorView { door: DoorState; other: string; offset: THREE.Vector3; planes: THREE.Plane[];
  sights: { post: THREE.Vector3; direction: THREE.Vector3 }[]; threshold: THREE.Plane }
// 井里下落时画面变白再变回来的高度区间：在最白的时候换成花园的画面。
const whiteStart = -200, whiteFull = -700, whiteEnd = gardenArrival.y + 140;
// 门从球离它 130 时开始打开，离它 50 时完全打开，每一步最多开合 openStep；球要在门前、和门的朝向夹角不超过 openLimit 的范围里。
// 走进页面房间这么深以后镜头转向那张纸。
const openFrom = 130, openSpan = 80, openStep = 0.06, arriveDepth = 150, arriveSeconds = 0.9;
const openLimit = THREE.MathUtils.degToRad(60);
// 暗路里灯光照到的半径：大约看得见前后五六格。
const lanternRadius = 240;
const up = new THREE.Vector3(0, 1, 0);

export class GameScene {
  private readonly root: HTMLElement;
  private readonly onRoute: (path: string) => void;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  private readonly canvas: HTMLCanvasElement;
  private readonly rendering: MonoRenderer;
  private readonly visualBuilder: VisualBuilder;
  private readonly localAvatar: THREE.Group;
  private readonly localHeightLine: HeightLine;
  private readonly remoteAvatars = new Map<string, RemoteAvatar>();
  private readonly keys = new Set<KeyName>();
  private readonly listenerAbort = new AbortController();
  private readonly presence: PresenceClient;
  private readonly speech: SpeechBubbles;
  private readonly blocks = walkableBlocks;
  private readonly navigation = new SafetyNavigationGraph(this.blocks);
  private readonly physics = new PhysicsEngine(solidBlocks);
  private readonly player = new PlayerState();
  private readonly ripple = new NavigationRipple(this.blocks);
  private readonly rooms = new Map<string, THREE.Group>();
  private readonly doors: DoorState[] = [];
  private readonly sightGuides: THREE.Mesh[] = [];
  private gardenGround!: THREE.Group;
  private readonly machines: { mechanism: Mechanism; objects: THREE.Group; marks: THREE.Mesh[]; colliders: Colliders | undefined }[] = [];
  private readonly checkpointMarkers: CheckpointMarker[] = [];
  private summitKey!: SummitKey;
  private room = 'outside';
  private view: DoorView | undefined;
  private pending: THREE.Vector3 | undefined;
  // face 是镜头最后从哪个方向正对卡片：镜头原来在卡片哪一侧，就从哪一侧看过去。
  private arriving: { page: PageRoom; card: PageCard; face: THREE.Vector3; elapsed: number; zoom: number; routed: boolean } | undefined;
  private readonly cards: PageCard[] = [];
  private zone: THREE.Vector3 = spawn;
  private respawn = spawn;
  private lockedShake = 0;
  // 花园的画面只在球进了井房以后才建：大多数访客到不了那里，建它要几十毫秒。
  private garden: Garden | undefined;
  private gardenSecrets!: GardenSecrets;
  private gardenActive = false;
  // 上一次画出来的画面所依据的状态；画面里没有东西变化时不重画。
  private renderedState = '';
  private gardenScheduled = false;
  private readonly overlay = document.createElement('div');
  private flash = 0;
  private flashWhite = false;
  private readonly mobile: MobileControls;
  private readonly controlPreview: ControlPreview;
  private readonly controlTutorial: ControlTutorial;
  private readonly canvasNavigation: CanvasNavigation;
  private readonly viewOffset = new THREE.Vector3();
  private readonly touchView = matchMedia('(pointer: coarse)').matches;
  private animationFrame = 0;
  private previousTime = performance.now();
  private accumulator = 0;
  private cameraAngle = Math.PI / 4;
  private targetCameraAngle = Math.PI / 4;
  private movementCameraAngle = Math.PI / 4;
  private wasMoving = false;
  private jumpPressed = false;
  private automaticJump = false;
  private routePending = false;
  private orientation: WasdOrientation = 2;
  private path: { position: THREE.Vector3; jump: boolean }[] = [];
  // 手机上从球开始拖动时，手指离开起点的屏幕位移。
  private stick: THREE.Vector2 | undefined;
  private destroyed = false;

  public constructor(root: HTMLElement, onRoute: (path: string) => void) {
    this.root = root; this.onRoute = onRoute;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'scene-canvas'; this.root.append(this.canvas);
    this.rendering = new MonoRenderer(this.canvas); this.visualBuilder = new VisualBuilder(this.rendering);
    this.overlay.className = 'scene-overlay'; this.root.append(this.overlay);
    showKeyInHeader();
    this.localAvatar = this.visualBuilder.createPlayerMesh();
    this.localHeightLine = new HeightLine(this.visualBuilder, this.blocks); this.localAvatar.add(this.localHeightLine);
    this.camera.zoom = this.touchView ? 1.5 : 1;
    const stored = Number(localStorage.getItem('mono-wasd-orientation') ?? 2);
    if (!controlModeOrder.includes(stored as WasdOrientation)) throw new Error('Invalid WASD orientation');
    this.orientation = stored as WasdOrientation;
    this.controlPreview = new ControlPreview(root);
    this.controlTutorial = new ControlTutorial(root);
    this.buildScene(); this.installInput();
    this.canvasNavigation = new CanvasNavigation(this.canvas, this.navigateToPoint, this.applyViewGesture,
      // 手指按在球上（边上留 12 像素好按）才算抓住了球。
      (point) => { const ball = this.ballOnScreen(); return point.distanceTo(ball.center) <= ball.radius + 12; },
      (offset) => { this.stick = offset; if (offset) { this.path = []; this.pending = undefined; } });
    this.speech = new SpeechBubbles(root, (text) => this.presence.speak(text), () => this.resetInput());
    this.presence = new PresenceClient(import.meta.env.VITE_PRESENCE_WS_URL as string | undefined,
      (avatars) => this.receiveAvatars(avatars), (message) => this.speech.show(message));
    this.gardenSecrets = new GardenSecrets(root, this.presence);
    this.mobile = new MobileControls(root, (action, pressed) => {
      if (this.routePending || this.speech.editing) return;
      if (action === 'rotateLeft' && pressed) this.targetCameraAngle += Math.PI / 2;
      else if (action === 'rotateRight' && pressed) this.targetCameraAngle -= Math.PI / 2;
      else if (action === 'jump') this.setJump(pressed);
    });
    this.resize(); window.addEventListener('resize', this.resize, { signal: this.listenerAbort.signal });
    this.warmNavigation();
    void Promise.all([physicsReady, this.visualBuilder.ready()]).then(() => {
      if (!this.destroyed) this.animationFrame = window.requestAnimationFrame(this.frame);
    });
  }

  public destroy(): void {
    this.destroyed = true; this.listenerAbort.abort(); this.presence.destroy(); window.cancelAnimationFrame(this.animationFrame);
    this.mobile.dispose(); this.canvasNavigation.dispose(); this.controlPreview.dispose(); this.controlTutorial.dispose(); this.physics.dispose();
    this.speech.destroy(); this.garden?.dispose(); this.gardenSecrets.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    for (const root of [this.scene, this.gardenGround, ...this.rooms.values(), ...this.doors.flatMap((door) => door.gates)]) {
      root.traverse((object) => { if (object instanceof THREE.Mesh) geometries.add(object.geometry); });
    }
    for (const geometry of geometries) geometry.dispose();
    for (const card of this.cards) card.dispose();
    this.visualBuilder.dispose(); this.rendering.dispose(); this.root.replaceChildren();
  }

  private readonly resize = (): void => {
    const width = this.root.clientWidth, height = this.root.clientHeight;
    const aspect = width / Math.max(height, 1), halfHeight = (width < height ? 1000 / aspect : VIEWPORT.frustumSize) / 2;
    this.camera.left = -halfHeight * aspect; this.camera.right = halfHeight * aspect; this.camera.top = halfHeight; this.camera.bottom = -halfHeight;
    this.camera.updateProjectionMatrix(); this.rendering.resize(width, height);
    this.renderedState = '';
  };

  // 在浏览器空闲的时候一点点算好寻路要用的结果；Safari 没有 requestIdleCallback，每次算 6 毫秒。
  private warmNavigation(): void {
    const next = (): void => {
      if (this.destroyed) return;
      if (typeof window.requestIdleCallback === 'function') {
        window.requestIdleCallback((deadline) => { if (!this.navigation.warm(() => deadline.timeRemaining() > 2)) next(); });
      } else {
        setTimeout(() => { const until = performance.now() + 6; if (!this.navigation.warm(() => performance.now() < until)) next(); }, 50);
      }
    };
    next();
  }

  private roomGroup(room: string): THREE.Group {
    let group = this.rooms.get(room);
    if (!group) { group = new THREE.Group(); group.name = `Room:${room}`; this.rooms.set(room, group); }
    return group;
  }

  private buildScene(): void {
    // 每个房间一组物件。只有球所在的房间和透过开着的门看到的房间会被画出来。
    for (const [room, parts] of roomBlocks) {
      const group = this.roomGroup(room);
      // 一个房间里分开的几片地方各成一组，画面外的那几片不画。
      for (const blocks of parts) group.add(this.visualBuilder.createLevelMesh(blocks));
      this.scene.add(group);
    }
    this.scene.add(this.ripple);
    // 视线引导：每 18 单位一段 9 单位长的虚线，沿本地 x 轴伸出 480 单位，线宽和门内图形相同。
    for (let index = 0; index < 2; index += 1) {
      const dashes: Segment[] = [];
      for (let start = 10; start < 480; start += 18) dashes.push([new THREE.Vector3(start, 0, 0), new THREE.Vector3(start + 9, 0, 0)]);
      const guide = this.visualBuilder.createStroke(dashes);
      guide.material = this.rendering.fineStroke;
      guide.name = 'SightGuide'; guide.visible = false;
      this.sightGuides.push(guide); this.scene.add(guide);
    }
    // 花园的地面由花园自己绘制，这份方块只用来接收点击。
    this.gardenGround = this.visualBuilder.createLevelMesh([...gardenFloor, ...gardenSeat]);
    this.gardenGround.updateMatrixWorld(true);
    for (const portal of portals) this.addDoor(portal);
    for (const page of pageRooms) {
      const card = new PageCard(this.visualBuilder, page);
      this.cards.push(card); this.roomGroup(page.room).add(card.group);
    }
    for (const { room, position } of checkpoints) {
      const marker = this.visualBuilder.createCheckpoint(position);
      this.checkpointMarkers.push(marker); this.roomGroup(room).add(marker);
    }
    this.summitKey = new SummitKey(this.visualBuilder);
    this.roomGroup('outside').add(this.summitKey.group);
    // 合作区的机关：闸墙一开始立着，断桥一开始没有。踏板画成两层方框，踩住时里面一层消失。
    const coop = this.roomGroup('coop');
    for (const mechanism of mechanisms) {
      const objects = this.visualBuilder.createLevelMesh(mechanism.blocks);
      const marks = mechanism.plates.map((plate) => {
        const square = (half: number): THREE.Mesh => {
          const corners = [[-half, -half], [half, -half], [half, half], [-half, half]]
            .map(([x, z]) => new THREE.Vector3(plate.x + x, plate.y - playerRadius + 0.8, plate.z + z));
          return this.visualBuilder.createStroke(corners.map((point, index) => [point, corners[(index + 1) % 4]]));
        };
        const mark = square(7);
        coop.add(square(14), mark);
        return mark;
      });
      coop.add(objects);
      this.machines.push({ mechanism, objects, marks, colliders: mechanism.kind === 'wall' ? this.physics.addBlocks(mechanism.blocks) : undefined });
    }
    this.localAvatar.position.copy(spawn); this.scene.add(this.localAvatar);
    this.player.place(spawn);
  }

  // 一扇门在门前和门后的房间里各立一次：同样的门框、门扇和图形。门框的立柱和横梁是实心的。暗路两头的门扇上什么也不画。
  private addDoor(portal: Portal): void {
    const angle = portal.normal.x !== 0 ? Math.PI / 2 : 0;
    const graphics: DoorGraphics | undefined = portal.door ? doorGraphics[portal.door.graphics]
      : portal.kind === 'secret' ? undefined : { symbol: portal.kind === 'key' ? keyholeSymbol : pairSymbol, extent: 34 };
    const tangent = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle));
    const facing = portal.normal.dot(new THREE.Vector3(Math.sin(angle), 0, Math.cos(angle)));
    const places = [{ room: portal.front, position: portal.position }, { room: portal.back, position: portal.twin }];
    const gates = places.map(({ room, position }) => {
      const gate = this.visualBuilder.createSiteGate(position, angle, graphics);
      gate.name = `Gate:${portal.id}`;
      this.roomGroup(room).add(gate);
      const base = position.clone().setY(position.y - playerRadius);
      for (const side of [-29, 29]) this.physics.addBox(base.clone().addScaledVector(tangent, side).setY(base.y + 36), this.frameExtent(tangent, 0, 36));
      this.physics.addBox(base.clone().setY(base.y + 72), this.frameExtent(tangent, 29, CONFIG.thickness / 2));
      return gate;
    });
    this.doors.push({ portal, gates, leaves: gates.map((gate) => gate.getObjectByName('DoorLeaf')!), tangent, facing, open: 0, swing: 1, solid: undefined, leafSolid: [], seen: portal.kind === 'secret' ? 0 : 1 });
  }

  // 门扇绕立柱转开 open 时，在 position 处那一侧的门扇：hinge 是立柱脚下，along 是门扇从立柱伸出去的方向，yaw 是它绕竖直方向的角度。
  private leafPose(door: DoorState, position: THREE.Vector3, open: number): { hinge: THREE.Vector3; along: THREE.Vector3; yaw: number } {
    const yaw = Math.atan2(-door.tangent.z, door.tangent.x) + Math.PI / 2 * open * door.swing;
    const hinge = position.clone().setY(position.y - playerRadius).addScaledVector(door.tangent, -29);
    return { hinge, along: new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw)), yaw };
  }

  // 转到 open 的门扇会不会压到球：球心离门扇所在的那条线段不到一个半径，并且高度上有重叠。
  private leafTouchesPlayer(door: DoorState, open: number): boolean {
    const position = this.room === door.portal.front ? door.portal.position : this.room === door.portal.back ? door.portal.twin : undefined;
    if (!position) return false;
    const { hinge, along } = this.leafPose(door, position, open);
    const offset = this.player.pos.clone().sub(hinge);
    if (offset.y < -playerRadius || offset.y > 72 + playerRadius) return false;
    const reach = THREE.MathUtils.clamp(offset.x * along.x + offset.z * along.z, 0, 58);
    return Math.hypot(offset.x - along.x * reach, offset.z - along.z * reach) < playerRadius + 1;
  }

  // 沿门的宽度方向长 length、高 height 的薄长方体的半边长，厚度是线宽。
  private frameExtent(tangent: THREE.Vector3, length: number, height: number): THREE.Vector3 {
    const half = CONFIG.thickness / 2;
    return new THREE.Vector3(Math.abs(tangent.x) * length + half, height, Math.abs(tangent.z) * length + half);
  }

  private installInput(): void {
    const keyMap: Record<string, KeyName | undefined> = { w: 'w', a: 'a', s: 's', d: 'd', q: 'q', e: 'e', arrowleft: 'q', arrowright: 'e', r: 'r', ' ': ' ' };
    window.addEventListener('keydown', (event) => {
      if (this.speech.editing || (event.target instanceof HTMLElement && event.target.isContentEditable)) return;
      if (event.repeat) return;
      if (event.key === 'Enter' && !this.routePending) {
        event.preventDefault();
        this.speech.open();
        this.updateSpeech();
        return;
      }
      if (this.routePending) {
        if (event.key === 'Tab' || keyMap[event.key.toLowerCase()]) event.preventDefault();
        return;
      }
      if (event.key === 'Tab') {
        event.preventDefault(); this.orientation = controlModeOrder[(controlModeOrder.indexOf(this.orientation) + 1) % controlModeOrder.length];
        localStorage.setItem('mono-wasd-orientation', String(this.orientation));
        this.resetInput(); this.controlPreview.show(this.orientation); return;
      }
      const key = keyMap[event.key.toLowerCase()]; if (!key) return; event.preventDefault();
      if (key === 'q') this.targetCameraAngle += Math.PI / 2; else if (key === 'e') this.targetCameraAngle -= Math.PI / 2; else if (key === 'r') this.resetPlayer(); else this.keys.add(key);
      if (key === ' ') this.setJump(true);
      if (['w', 'a', 's', 'd'].includes(key)) { this.path = []; this.pending = undefined; }
    }, { signal: this.listenerAbort.signal });
    window.addEventListener('keyup', (event) => { const key = keyMap[event.key.toLowerCase()]; if (key) { this.keys.delete(key); if (key === ' ') this.setJump(false); } }, { signal: this.listenerAbort.signal });
    window.addEventListener('blur', () => this.resetInput(), { signal: this.listenerAbort.signal });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.resetInput(); }, { signal: this.listenerAbort.signal });
  }

  private screenRay(point: THREE.Vector2): THREE.Raycaster {
    const bounds = this.canvas.getBoundingClientRect();
    const pointer = new THREE.Vector2((point.x - bounds.left) / bounds.width * 2 - 1, -((point.y - bounds.top) / bounds.height) * 2 + 1);
    const raycaster = new THREE.Raycaster(); raycaster.setFromCamera(pointer, this.camera);
    return raycaster;
  }

  // 自己的球在屏幕上的圆心和半径，单位是页面像素。
  private ballOnScreen(): { center: THREE.Vector2; radius: number } {
    const center = this.player.pos.clone().project(this.camera);
    const bounds = this.canvas.getBoundingClientRect();
    return {
      center: new THREE.Vector2(bounds.left + (center.x + 1) * bounds.width / 2, bounds.top + (1 - center.y) * bounds.height / 2),
      radius: playerRadius * bounds.height * this.camera.zoom / (this.camera.top - this.camera.bottom),
    };
  }

  // 摇杆推动的力：手指在屏幕上往哪边，球就往画面上的那边滚。屏幕上下方向对应的地面距离被俯视压扁了，换算时还原。
  // 离起点 12 像素以内不动，再往外 48 像素内从慢到快。
  private stickForce(): THREE.Vector3 | undefined {
    if (!this.stick || this.stick.length() < 12) return undefined;
    const angle = this.cameraAngle, pitch = VIEWPORT.cameraHeight / Math.hypot(VIEWPORT.cameraDistance, VIEWPORT.cameraHeight);
    const right = new THREE.Vector3(Math.cos(angle), 0, -Math.sin(angle)), forward = new THREE.Vector3(-Math.sin(angle), 0, -Math.cos(angle));
    const direction = right.multiplyScalar(this.stick.x).addScaledVector(forward, -this.stick.y / pitch).normalize();
    return direction.multiplyScalar(CONFIG.moveSpeed * Math.min(1, (this.stick.length() - 12) / 48));
  }

  private readonly navigateToPoint = (point: THREE.Vector2): void => {
    if (this.routePending || this.speech.editing) return;
    if (this.touchView) {
      const ball = this.ballOnScreen();
      if (point.distanceTo(ball.center) <= ball.radius) { this.speech.open(); this.updateSpeech(); return; }
    }
    const raycaster = this.screenRay(point);
    // 暗路里只有灯光照到的地面点得到。
    const topHit = (ground: THREE.Object3D): THREE.Intersection | undefined =>
      raycaster.intersectObject(ground.getObjectByName('BlackBlocks')!, false).find((hit) => hit.face && hit.face.normal.y > 0.99
        && (ground !== this.roomGroup('dark') || hit.point.distanceTo(this.player.pos) < lanternRadius * 0.8));
    if (this.gardenActive) {
      const hit = topHit(this.gardenGround);
      if (hit) this.walkTo(hit.point.clone().setY(hit.point.y + playerRadius + 0.02), hit.point);
      return;
    }
    // 自己房间里被门后的景象盖住的地面点不到；门后的房间只有看得见的那一片点得到。
    const view = this.view;
    const seen = (position: THREE.Vector3): boolean => Boolean(view?.planes.every((plane) => plane.distanceToPoint(position) >= 0));
    const here = topHit(this.roomGroup(this.room));
    const beyond = view ? topHit(this.roomGroup(view.other)) : undefined;
    if (view && beyond && seen(beyond.point) && (!here || seen(here.point) || beyond.distance < here.distance)) {
      // 点在门后：先走到门前，穿过门洞，过门以后再走向那个点。
      const { portal } = view.door;
      const front = this.room === portal.front;
      const center = front ? portal.position : portal.twin;
      const toward = portal.normal.clone().multiplyScalar(front ? -1 : 1);
      const approach = this.navigation.findPath(this.player.pos.clone(), center.clone().addScaledVector(toward, -24));
      this.path = [...approach, { position: center.clone().addScaledVector(toward, 26), jump: false }];
      this.pending = beyond.point.clone().sub(view.offset).setY(beyond.point.y - view.offset.y + playerRadius + 0.02);
      this.ripple.position.copy(view.offset); this.ripple.show(beyond.point);
      return;
    }
    if (here && !(view && seen(here.point))) this.walkTo(here.point.clone().setY(here.point.y + playerRadius + 0.02), here.point);
  };

  private walkTo(target: THREE.Vector3, mark: THREE.Vector3): void {
    const path = this.navigation.findPath(this.player.pos.clone(), target);
    if (!path.length) return;
    this.path = path; this.pending = undefined;
    this.ripple.position.set(0, 0, 0); this.ripple.show(mark);
  }

  private readonly applyViewGesture = (gesture: ViewGesture): void => {
    if (this.routePending || this.speech.editing) return;
    const ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.player.pos.y);
    const onGround = (point: THREE.Vector2): THREE.Vector3 => {
      const ray = this.screenRay(point).ray;
      return ray.at(-ground.distanceToPoint(ray.origin) / ground.normal.dot(ray.direction), new THREE.Vector3());
    };
    const before = onGround(gesture.previousCenter);
    this.camera.zoom = THREE.MathUtils.clamp(this.camera.zoom * gesture.scale, 1, 3);
    this.camera.updateProjectionMatrix();
    const after = onGround(gesture.center);
    const shift = before.sub(after); this.viewOffset.add(shift); this.camera.position.add(shift);
    this.camera.updateMatrixWorld();
    this.keepPlayerVisible();
  };

  private keepPlayerVisible(): void {
    if (!this.touchView) return;
    const width = this.root.clientWidth, height = this.root.clientHeight;
    const halfWidth = (this.camera.right - this.camera.left) / (2 * this.camera.zoom);
    const halfHeight = (this.camera.top - this.camera.bottom) / (2 * this.camera.zoom);
    const radius = (playerRadius + CONFIG.thickness) * height / (2 * halfHeight);
    const horizontalMargin = Math.min(width / 2, radius + 24);
    const viewport = this.speech.editing ? window.visualViewport : undefined;
    const visibleTop = viewport?.offsetTop ?? 0;
    const visibleBottom = visibleTop + (viewport?.height ?? height);
    const topMargin = visibleTop + Math.min((visibleBottom - visibleTop) / 2, radius + 76);
    const bottomMargin = height - visibleBottom + Math.min((visibleBottom - visibleTop) / 2, radius + 88);
    const point = this.player.pos.clone().project(this.camera);
    const x = THREE.MathUtils.clamp(point.x, -1 + 2 * horizontalMargin / width, 1 - 2 * horizontalMargin / width);
    const y = THREE.MathUtils.clamp(point.y, -1 + 2 * bottomMargin / height, 1 - 2 * topMargin / height);
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
    const lift = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1).setY(0);
    const shift = right.multiplyScalar((point.x - x) * halfWidth)
      .addScaledVector(lift, (point.y - y) * halfHeight / lift.lengthSq());
    this.viewOffset.add(shift); this.camera.position.add(shift); this.camera.updateMatrixWorld();
  }

  private readonly frame = (now: number): void => {
    if (this.destroyed) return; const delta = Math.min((now - this.previousTime) / 1000, 0.1); this.previousTime = now; this.accumulator += delta;
    // 一帧最多补四步，卡住的一帧不会让后面越补越慢。
    this.accumulator = Math.min(this.accumulator, 4 * fixedStep);
    while (this.accumulator >= fixedStep) { this.update(); this.accumulator -= fixedStep; } this.render(delta); this.animationFrame = window.requestAnimationFrame(this.frame);
  };

  private update(): void {
    if (this.routePending) return;
    const direct = new THREE.Vector2(Number(this.keys.has('d')) - Number(this.keys.has('a')), Number(this.keys.has('s')) - Number(this.keys.has('w')));
    let input = direct;
    let automatic = false;
    const stick = this.stickForce();
    if (!input.lengthSq() && !stick && this.path.length) {
      const next = this.path[0]; const delta = next.position.clone().sub(this.player.pos); delta.y = 0;
      if (next.jump && this.player.grounded && !this.automaticJump) {
        this.player.vel.x = this.player.vel.z = 0;
        this.player.jumpBuffer = 8;
        this.automaticJump = true;
      }
      if (delta.length() < 0.5) {
        if (!next.jump || this.player.grounded) { this.path.shift(); this.automaticJump = false; }
        if (!this.path.length) this.player.vel.set(0, this.player.vel.y, 0);
      } else { input = new THREE.Vector2(delta.x, delta.z); automatic = true; }
    }
    const force = new THREE.Vector3();
    if (stick) force.copy(stick);
    else if (input.lengthSq()) {
      if (automatic) {
        force.copy(navigationForce(this.player.pos, this.player.vel, this.path[0].position));
      } else {
        if (!this.wasMoving) this.movementCameraAngle = this.targetCameraAngle;
        const [x, z] = movementDirection(input.x, input.y, this.movementCameraAngle, this.orientation);
        force.set(x, 0, z).normalize().multiplyScalar(CONFIG.moveSpeed);
      }
    }
    const previous = this.player.pos.clone();
    if (!this.physics.step(this.player, force)) this.resetPlayer();
    else if (loopsToStart(this.player.pos)) this.loopToStart();
    // 站上柱顶以后，从柱顶跳下去和从广场掉下去一样，接回走廊上方。
    else if (this.player.pos.y < fallLimit(this.player.pos)) { if (this.summitKey.atop) this.loopToStart(); else this.resetPlayer(); }
    else this.crossDoors(previous);
    this.room = roomAt(this.player.pos);
    this.wasMoving = input.lengthSq() > 0; this.localAvatar.position.copy(this.player.pos);
    for (const remote of this.remoteAvatars.values()) {
      const target = new THREE.Vector3(remote.target.x, remote.target.y, remote.target.z);
      // 访客穿过门时位置会跳到另一个房间，这时直接放过去。
      if (remote.object.position.distanceTo(target) > 200) remote.object.position.copy(target); else remote.object.position.lerp(target, 0.22);
    }
    this.resolveAvatarOverlap();
    this.updateRespawn(); this.updateMechanisms(); this.updateDoors();
    this.summitKey.step(this.player.pos, this.player.grounded);
    if (!this.speech.editing) this.checkArrival();
    const rounded = (value: number): number => Math.round(value * 10) / 10;
    this.presence.publish({ x: rounded(this.player.pos.x), y: rounded(this.player.pos.y), z: rounded(this.player.pos.z),
      vx: rounded(this.player.vel.x), vy: rounded(this.player.vel.y), vz: rounded(this.player.vel.z) });
  }

  private resolveAvatarOverlap(): void {
    for (const remote of this.remoteAvatars.values()) {
      const remotePosition = new THREE.Vector3(remote.target.x, remote.target.y, remote.target.z);
      const delta = this.player.pos.clone().sub(remotePosition); const distance = delta.length();
      if (distance < playerRadius * 2) {
        if (distance < 0.01) delta.set(this.presence.identity < remote.target.id ? -1 : 1, 0, 0); else delta.divideScalar(distance);
        const candidate = remotePosition.clone().addScaledVector(delta, playerRadius * 2 + 0.02);
        // 只把球推到下方有完整支撑的位置。
        if (this.navigation.isSafe(new THREE.Vector3(candidate.x, this.player.pos.y, candidate.z))) {
          this.player.pos.copy(candidate);
          if (this.player.vel.dot(delta) < 0) this.player.vel.addScaledVector(delta, -this.player.vel.dot(delta));
        }
      }
    }
    this.localAvatar.position.copy(this.player.pos);
  }

  // 球从门洞里越过门所在的平面时，被平移到同一扇门在另一个房间里的位置。两边画出来的景象相同，所以看不出跳动。
  private crossDoors(previous: THREE.Vector3): void {
    for (const door of this.doors) {
      if (door.open <= 0) continue;
      const { portal } = door;
      const front = this.room === portal.front;
      if (!front && this.room !== portal.back) continue;
      const center = front ? portal.position : portal.twin;
      const offset = this.player.pos.clone().sub(center);
      if (Math.abs(offset.dot(door.tangent)) > 29 || Math.abs(offset.y) > 90) continue;
      const before = previous.clone().sub(center).dot(portal.normal), after = offset.dot(portal.normal);
      if (front ? before >= 0 && after < 0 : before <= 0 && after > 0) {
        this.player.pos.add(front ? portal.twin.clone().sub(portal.position) : portal.position.clone().sub(portal.twin));
        this.ripple.position.set(0, 0, 0);
        this.automaticJump = false;
        this.path = this.pending ? this.navigation.findPath(this.player.pos.clone(), this.pending) : [];
        this.pending = undefined;
        return;
      }
    }
  }

  // 球走近一扇能开的门，门扇绕立柱转开；离开以后关上。关着的门扇是实心的，钥匙门没有钥匙时一直关着。
  private updateDoors(): void {
    for (const door of this.doors) {
      const { portal } = door;
      const front = this.room === portal.front;
      if (portal.kind === 'secret') {
        // 暗路两头的门：球走到离门 60 以内时，门前的那一份从地面长出来；门关上、球走到 140 以外才收回去。球在暗路里时两扇门都在。
        const near = Math.hypot(this.player.pos.x - portal.position.x, this.player.pos.z - portal.position.z);
        const level = Math.abs(this.player.pos.y - portal.position.y) < 90;
        const show = this.room === portal.back || door.open > 0 || (front && level && (near < 60 || (near < 140 && door.seen > 0)));
        door.seen = THREE.MathUtils.clamp(door.seen + (show ? 1 : -1) / 18, 0, 1);
      }
      let target = 0;
      if ((front || this.room === portal.back) && door.seen >= 1 && !(portal.kind === 'key' && !hasKey())) {
        const offset = this.player.pos.clone().sub(front ? portal.position : portal.twin);
        // ahead 是球在门的哪一侧、离门多远（在自己这一侧为正），aside 是球离门洞中线多远。
        const ahead = offset.dot(portal.normal) * (front ? 1 : -1), aside = Math.abs(offset.dot(door.tangent));
        // 门只为站在门洞前方的球打开：门前的房间里要在门的正面，门后的房间里要在门的背面，
        // 并且从门洞看过去，球和门的朝向的夹角不超过 openLimit。从门旁边经过时门不开。
        if (ahead > -2 && Math.abs(offset.y) < 90 && aside <= 29 + Math.max(0, ahead) * Math.tan(openLimit)) {
          target = THREE.MathUtils.clamp((openFrom - Math.hypot(offset.x, offset.z)) / openSpan, 0, 1);
        }
      }
      // 门扇每一步最多转动 openStep，离开门洞前方以后慢慢关上，不会一下子合上。
      let open = door.open + THREE.MathUtils.clamp(target - door.open, -openStep, openStep);
      // 门扇朝背离球的一侧转开，开着的过程中保持这个方向。
      if (open > 0 && door.open === 0) door.swing = (front ? 1 : -1) * door.facing;
      // 门扇是实心的：转过去会压到球时停在原处，等球让开。
      if (open !== door.open && open > 0 && this.leafTouchesPlayer(door, open)) open = door.open;
      if (open !== door.open) {
        this.physics.removeBlocks(door.leafSolid);
        door.leafSolid = open > 0 ? [portal.position, portal.twin].map((position) => {
          const { hinge, along, yaw } = this.leafPose(door, position, open);
          return this.physics.addBox(hinge.addScaledVector(along, 29).setY(hinge.y + 36), new THREE.Vector3(29, 36, CONFIG.thickness / 2), yaw);
        }) : [];
      }
      door.open = open;
      for (const leaf of door.leaves) {
        leaf.rotation.y = Math.PI / 2 * open * door.swing;
        leaf.getObjectByName('DoorLeafEdge')!.visible = open > 0.01;
      }
      if (open >= 0.9 && door.solid) {
        this.physics.removeBlocks(door.solid); door.solid = undefined;
      } else if (open < 0.9 && !door.solid) {
        door.solid = [portal.position, portal.twin].map((position) =>
          this.physics.addBox(position.clone().setY(position.y - playerRadius + 36), this.frameExtent(door.tangent, 29, 36)));
      }
    }
    // 没有钥匙时碰到钥匙门，钥匙孔晃一下。
    const key = this.doors.find((door) => door.portal.kind === 'key')!;
    const touching = this.room === 'outside' && this.player.grounded && Math.abs(this.player.pos.y - key.portal.position.y) < 4
      && Math.hypot(this.player.pos.x - key.portal.position.x, this.player.pos.z - key.portal.position.z) < 24;
    if (touching && !hasKey() && this.lockedShake <= 0) this.lockedShake = 0.45;
  }

  // 在页面房间里朝卡片走得够深，镜头转成正对这张卡片，然后换成真正的页面。
  private checkArrival(): void {
    const page = pageRooms.find((candidate) => candidate.room === this.room);
    const card = this.cards.find((candidate) => candidate.room === page);
    if (!page || !card || this.arriving || !this.player.grounded) return;
    if (this.player.pos.clone().sub(page.origin).dot(page.forward) < arriveDepth) return;
    this.routePending = true;
    this.resetInput(); this.player.vel.set(0, 0, 0);
    const toward = page.forward.clone().negate();
    const side = new THREE.Vector3(Math.sin(this.cameraAngle), 0, Math.cos(this.cameraAngle));
    const face = side.dot(toward) >= 0 ? toward : page.forward.clone();
    this.arriving = { page, card, face, elapsed: 0, zoom: this.camera.zoom, routed: false };
  }

  // 从塔区广场或花园掉出去的球，从走廊起点的上方掉回来。
  private loopToStart(): void {
    this.flashWhite = this.gardenActive; this.flash = this.gardenActive ? 1 : 0;
    this.player.pos.copy(loopArrival); this.player.vel.set(0, -12, 0);
    this.resetInput(); this.viewOffset.set(0, 0, 0);
  }

  // 重来的位置：站在哪个区域里就是那个区域的入口，走廊上是起点；碰到旗子以后是那面旗子。
  private updateRespawn(): void {
    const position = this.player.pos;
    if (this.player.grounded) {
      const entry = zoneEntry(position);
      // 换了区域才回到入口，同一个区域里碰过的旗子一直有效。
      if (entry && entry !== this.zone) { this.zone = entry; this.respawn = entry; }
      for (const checkpoint of checkpoints) if (position.distanceTo(checkpoint.position) < 30) this.respawn = checkpoint.position;
      // 暗路上没有旗子，掉下去回到最后站过的那一块。
      if (this.room === 'dark') for (const point of darkRoute) if (position.distanceTo(point) < 30) this.respawn = point;
    }
    this.checkpointMarkers.forEach((marker, index) => marker.setActive(this.respawn === checkpoints[index].position));
  }

  // 踏板上有球就算踩住：闸墙撤掉，断桥出现；球都离开以后恢复原样。访客的位置来自 presence，每个浏览器各自计算。
  private updateMechanisms(): void {
    const balls = [this.player.pos, ...[...this.remoteAvatars.values()].map(({ target }) => new THREE.Vector3(target.x, target.y, target.z))];
    for (const machine of this.machines) {
      const { kind, plates, blocks } = machine.mechanism;
      const pressed = plates.map((plate) => balls.some((ball) => Math.abs(ball.y - plate.y) < 6 && Math.hypot(ball.x - plate.x, ball.z - plate.z) < 26));
      machine.marks.forEach((mark, index) => { mark.visible = !pressed[index]; });
      const present = pressed.some(Boolean) === (kind === 'bridge');
      if (!present && machine.colliders) {
        this.physics.removeBlocks(machine.colliders); machine.colliders = undefined;
      } else if (present && !machine.colliders) {
        // 自己的球还在这些方块的位置时先不放回去，免得把球卡在里面。
        const inside = blocks.some((block) => Math.abs(this.player.pos.x - block.gx * 40) < 42 && Math.abs(this.player.pos.z - block.gz * 40) < 42
          && Math.abs(this.player.pos.y - block.gy * 40) < 42);
        if (!inside) machine.colliders = this.physics.addBlocks(blocks);
      }
      machine.objects.visible = Boolean(machine.colliders);
    }
  }

  private setJump(pressed: boolean): void { if (this.routePending) return; this.player.jump(pressed, this.jumpPressed); this.jumpPressed = pressed; }
  private resetInput(): void { this.keys.clear(); this.mobile?.reset(); this.canvasNavigation?.reset(); this.jumpPressed = this.wasMoving = this.automaticJump = false; this.player.jumpBuffer = 0; this.path = []; this.pending = undefined; }
  // 站上柱顶以后，重来回到柱顶。
  private resetPlayer(): void {
    this.player.place(this.summitKey.atop ? summit : this.respawn); this.resetInput();
  }

  // 球透过开着的门能看到的那一片：门洞以外，并且夹在从门框两侧沿视线伸出去的两条线之间。门开到多大，门洞就按多大算。
  // 三条边都按画面来分：每条边所在的平面包含镜头的视线方向，所以门后的东西在画面上不会越过地上的门槛和两条虚线。
  // 球站在门洞里时，门后的半边全部看得见；球在门洞两旁越过了门所在的平面时，什么都看不见。
  private doorView(): DoorView | undefined {
    const door = this.doors.filter((candidate) => candidate.open > 0.02
      && (candidate.portal.front === this.room || candidate.portal.back === this.room)).sort((a, b) => b.open - a.open)[0];
    if (!door) return undefined;
    const { portal } = door;
    const front = this.room === portal.front;
    const center = front ? portal.position : portal.twin;
    const toward = portal.normal.clone().multiplyScalar(front ? -1 : 1);
    const eye = this.player.pos.clone().setY(center.y);
    const relative = eye.clone().sub(center);
    const ahead = -relative.dot(toward);
    if (ahead <= 2 && Math.abs(relative.dot(door.tangent)) > 29) return undefined;
    const look = this.camera.getWorldDirection(new THREE.Vector3());
    const floor = (point: THREE.Vector3): THREE.Vector3 => point.clone().setY(center.y - playerRadius);
    // 地面上经过 point、沿水平方向 along 的一条线，和镜头的视线方向张成的平面；inside 所在的一侧为正。
    const screenPlane = (point: THREE.Vector3, along: THREE.Vector3, inside: THREE.Vector3): THREE.Plane => {
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(along.clone().cross(look).normalize(), point);
      return plane.distanceToPoint(inside) < 0 ? plane.negate() : plane;
    };
    const planes = [screenPlane(floor(center), door.tangent, floor(center).addScaledVector(toward, 40))];
    const sights: { post: THREE.Vector3; direction: THREE.Vector3 }[] = [];
    const posts = [-1, 1].map((side) => center.clone().addScaledVector(door.tangent, side * 29 * door.open));
    posts.forEach((post, index) => {
      // 球在门前时，视线从球心经过门框，越靠近门越贴近墙；球到了门洞里，两条视线贴着墙，就是门槛本身，
      // 门后的半边全部看得见。两种情况在门所在的平面上接得上，过门的一路上视野连续地张开、再收拢。
      const direction = ahead > 2 ? post.clone().sub(eye).setY(0).normalize() : door.tangent.clone().multiplyScalar(index ? 1 : -1);
      if (ahead > 2) planes.push(screenPlane(floor(post), direction, floor(posts[1 - index])));
      sights.push({ post, direction });
    });
    while (planes.length < 3) planes.push(new THREE.Plane(up, 1e9));
    const offset = front ? portal.position.clone().sub(portal.twin) : portal.twin.clone().sub(portal.position);
    const threshold = new THREE.Plane().setFromNormalAndCoplanarPoint(toward, center);
    return { door, other: front ? portal.back : portal.front, offset, planes, sights, threshold };
  }

  // 视线的两条边：从门框两侧沿视线伸进门后的虚线，告诉人看得见的部分到哪里为止。
  private updateSightGuides(): void {
    this.sightGuides.forEach((guide, index) => {
      const sight = this.view?.sights[index];
      guide.visible = Boolean(sight);
      if (!sight) return;
      guide.position.copy(sight.post).setY(sight.post.y - playerRadius + 0.8);
      guide.rotation.set(0, Math.atan2(-sight.direction.z, sight.direction.x), 0);
    });
  }

  // 画面所依据的全部状态。和上一次画的一样、也没有正在播放的动画时，这一帧不重画。
  private renderState(): string {
    const values = [...this.player.pos.toArray(), ...this.viewOffset.toArray(), this.camera.zoom, this.cameraAngle, ...this.respawn.toArray()];
    for (const remote of this.remoteAvatars.values()) values.push(...remote.object.position.toArray());
    for (const door of this.doors) values.push(door.open, door.seen);
    for (const machine of this.machines) values.push(machine.colliders ? 1 : 0, ...machine.marks.map((mark) => Number(mark.visible)));
    return values.map((value) => Math.round(value * 100)).join(',');
  }

  private render(delta: number): void {
    this.cameraAngle = THREE.MathUtils.damp(this.cameraAngle, this.targetCameraAngle, 18, delta);
    const animating = Boolean(this.arriving) || this.gardenActive || this.ripple.visible || this.lockedShake > 0 || this.flash > 0
      || Math.abs(this.cameraAngle - this.targetCameraAngle) > 1e-4 || this.checkpointMarkers.some((marker) => marker.animating)
      || this.speech.active || this.summitKey.animating || this.cards.some((card) => card.animating);
    const state = this.renderState();
    if (!animating && state === this.renderedState) {
      this.controlPreview.update(this.camera, this.targetCameraAngle, delta, this.root.clientHeight);
      this.controlTutorial.update(delta, this.orientation);
      return;
    }
    this.renderedState = state;
    this.summitKey.animate(delta);
    const center = this.player.pos.clone().add(this.viewOffset);
    const eye = new THREE.Vector3(Math.sin(this.cameraAngle) * VIEWPORT.cameraDistance, VIEWPORT.cameraHeight, Math.cos(this.cameraAngle) * VIEWPORT.cameraDistance);
    this.camera.up.copy(up);
    if (this.arriving) {
      // 镜头从斜上方放平，转到正对卡片，卡片放大到铺满画面，然后换成真正的页面。
      const { page, face } = this.arriving;
      this.arriving.elapsed += delta;
      const amount = THREE.MathUtils.smootherstep(this.arriving.elapsed / arriveSeconds, 0, 1);
      center.lerp(page.card.clone().setY(page.card.y + cardHeight / 2), amount);
      // 镜头最后停在卡片前 24 处，比球和门都近，球和门框不会挡在卡片前面。
      eye.lerp(face.clone().multiplyScalar(24), amount);
      const fit = Math.min((this.camera.right - this.camera.left) / cardWidth, (this.camera.top - this.camera.bottom) / cardHeight);
      this.camera.zoom = THREE.MathUtils.lerp(this.arriving.zoom, fit, amount);
      this.camera.updateProjectionMatrix();
      if (this.arriving.elapsed >= arriveSeconds + 0.12 && !this.arriving.routed) {
        this.arriving.routed = true;
        this.onRoute(page.door.path);
      }
    }
    this.camera.position.copy(center).add(eye);
    this.camera.lookAt(center); this.localAvatar.quaternion.copy(this.camera.quaternion); for (const remote of this.remoteAvatars.values()) remote.object.quaternion.copy(this.camera.quaternion);
    this.localHeightLine.update(); for (const remote of this.remoteAvatars.values()) remote.heightLine.update();
    this.camera.updateMatrixWorld();
    if (!this.arriving) this.keepPlayerVisible();
    this.ripple.update(delta);
    this.lockedShake = Math.max(0, this.lockedShake - delta);
    for (const door of this.doors) if (door.portal.kind === 'key') {
      for (const leaf of door.leaves) leaf.getObjectByName('DoorSymbol')!.position.x = 29 + Math.sin(this.lockedShake * 60) * 2.2 * this.lockedShake / 0.45;
    }
    this.view = this.gardenActive ? undefined : this.doorView();
    // 视线照进页面房间时，那里的卡片从地面的远边投出来；看不到时收回去。
    for (const card of this.cards) card.update(card.room.room === this.room || this.view?.other === card.room.room, delta);
    // 访客的球放进它所在的房间，和那个房间一起画、一起被视线裁剪。和自己在同一个房间、站在门前这一侧的访客，
    // 在门后景象的前面，和自己的球一样不裁剪。
    const freeAvatars: THREE.Object3D[] = [];
    for (const remote of this.remoteAvatars.values()) {
      const room = roomAt(remote.object.position);
      const free = this.view !== undefined && room === this.room && this.view.threshold.distanceToPoint(remote.object.position) < 0;
      const parent = free ? this.scene : this.roomGroup(room);
      if (remote.object.parent !== parent) parent.add(remote.object);
      if (free) freeAvatars.push(remote.object);
    }
    // 开着的门由自己这一侧的那一份画出来，不受裁剪；另一个房间里的那一份和它重合，不画。
    for (const group of this.rooms.values()) group.position.set(0, 0, 0);
    if (this.view) this.roomGroup(this.view.other).position.copy(this.view.offset);
    for (const door of this.doors) {
      const active = this.view?.door === door;
      door.gates.forEach((gate, index) => {
        const room = index === 0 ? door.portal.front : door.portal.back;
        const parent = active && room === this.room ? this.scene : this.roomGroup(room);
        if (gate.parent !== parent) parent.add(gate);
        const seen = index === 0 ? door.seen : 1;
        gate.visible = !(active && room !== this.room) && seen > 0;
        gate.scale.y = Math.max(0.001, THREE.MathUtils.smootherstep(seen, 0, 1));
      });
    }
    const avatars = [this.localAvatar, ...[...this.remoteAvatars.values()].map((remote) => remote.object)];
    this.scene.updateMatrixWorld(true);
    for (const marker of this.checkpointMarkers) marker.update(this.camera, avatars, delta, this.root.clientHeight);
    this.scene.updateMatrixWorld(true);
    // 掉进井里以后画面变白，在最白的时候换成花园的画面，快到地面时再清晰起来；从花园的门洞掉出去时同样变白。
    const position = this.player.pos;
    const inColumn = Math.abs(position.x - wellCenter.x) < 260 && Math.abs(position.z - wellCenter.z) < 260;
    const nearGarden = Math.hypot(position.x - wellCenter.x, position.z - wellCenter.z) < 2400 && position.y < whiteFull;
    const garden = this.gardenActive ? nearGarden : inColumn && position.y < whiteFull;
    if (garden !== this.gardenActive) {
      this.gardenActive = garden;
      this.rendering.renderer.outputColorSpace = garden ? THREE.SRGBColorSpace : THREE.LinearSRGBColorSpace;
    }
    const floor = gardenLevel * 40;
    const white = this.gardenActive
      ? Math.max(THREE.MathUtils.clamp((position.y - whiteEnd) / 300, 0, 1), THREE.MathUtils.clamp((floor - 40 - position.y) / 200, 0, 1))
      : inColumn ? THREE.MathUtils.clamp((whiteStart - position.y) / (whiteStart - whiteFull), 0, 1) : 0;
    this.flash = Math.max(0, this.flash - delta / 0.5);
    const background = white > 0 || this.flashWhite ? '#fff' : '#000', opacity = String(Math.max(white, this.flash));
    if (this.overlay.style.background !== background) this.overlay.style.background = background;
    if (this.overlay.style.opacity !== opacity) this.overlay.style.opacity = opacity;
    // 球进了井房，就在空闲时把花园建好，等掉下去时直接能用。
    if (!this.garden && (this.room === 'well' || this.gardenActive)) {
      if (this.gardenActive) this.garden = new Garden(this.rendering.renderer);
      else if (!this.gardenScheduled) {
        this.gardenScheduled = true;
        const build = (): void => { if (!this.garden && !this.destroyed) this.garden = new Garden(this.rendering.renderer); };
        // Safari 没有 requestIdleCallback，改用一个短延时。
        if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(build, { timeout: 1500 }); else setTimeout(build, 200);
      }
    }
    if (this.gardenActive) {
      const balls = [{ id: this.presence.identity, position, local: true }];
      for (const [id, remote] of this.remoteAvatars) if (inGarden(remote.object.position)) balls.push({ id, position: remote.object.position, local: false });
      this.garden!.render(this.camera, balls, delta);
    } else {
      const here = this.roomGroup(this.room);
      this.updateSightGuides();
      const free = [this.localAvatar, this.ripple, ...this.sightGuides, ...freeAvatars,
        ...this.doors.flatMap((door) => door.gates.filter((gate) => gate.parent === this.scene))];
      // 暗路只照亮球附近：画暗路的那一组带上以球为中心的灯光，球自己和别的房间照常画。
      const lantern = (room: string): THREE.Vector4 | undefined => room === 'dark' ? new THREE.Vector4(position.x, position.y, position.z, lanternRadius) : undefined;
      const passes: RenderPass[] = this.view ? [
        { objects: [here], mode: 2, planes: this.view.planes, lantern: lantern(this.room) },
        { objects: [this.roomGroup(this.view.other)], mode: 1, planes: this.view.planes, lantern: lantern(this.view.other) },
        { objects: free, mode: 0 },
      ] : this.room === 'dark' ? [{ objects: [here], mode: 0, lantern: lantern(this.room) }, { objects: free, mode: 0 }]
        : [{ objects: [here, ...free], mode: 0 }];
      this.rendering.render(this.scene, this.camera, passes);
    }
    this.gardenSecrets.update(position, this.gardenActive, this.player.grounded);
    this.controlPreview.update(this.camera, this.targetCameraAngle, delta, this.root.clientHeight);
    this.controlTutorial.update(delta, this.orientation);
    this.updateSpeech();
  }

  private updateSpeech(): void {
    const width = this.root.clientWidth, height = this.root.clientHeight;
    const radius = playerRadius * height * this.camera.zoom / (this.camera.top - this.camera.bottom);
    const project = (position: THREE.Vector3): { x: number; y: number } => {
      const point = position.clone().project(this.camera);
      return { x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2 - radius - 10 };
    };
    const positions = new Map<string, { x: number; y: number }>();
    const localMessage = project(this.player.pos);
    if (this.speech.editing) localMessage.y -= this.speech.editorHeight + 8;
    positions.set(this.presence.identity, localMessage);
    for (const [id, remote] of this.remoteAvatars) {
      if (this.player.pos.distanceTo(new THREE.Vector3(remote.target.x, remote.target.y, remote.target.z)) <= speechRange) {
        positions.set(id, project(remote.object.getWorldPosition(new THREE.Vector3())));
      }
    }
    this.speech.update(project(this.player.pos), positions, this.presence.identity);
  }

  private receiveAvatars(avatars: Map<string, AvatarState>): void {
    for (const [id, avatar] of avatars) {
      let remote = this.remoteAvatars.get(id);
      if (!remote) {
        const object = this.visualBuilder.createPlayerMesh();
        const heightLine = new HeightLine(this.visualBuilder, this.blocks);
        object.add(heightLine);
        remote = { target: avatar, object, heightLine };
        object.position.set(avatar.x, avatar.y, avatar.z);
        this.remoteAvatars.set(id, remote);
        this.roomGroup(roomAt(object.position)).add(object);
      } else remote.target = avatar;
    }
    for (const [id, remote] of this.remoteAvatars) if (!avatars.has(id)) {
      this.speech.remove(id);
      remote.object.removeFromParent();
      const geometries = new Set<THREE.BufferGeometry>();
      remote.object.traverse((object) => { if (object instanceof THREE.Mesh) geometries.add(object.geometry); });
      for (const geometry of geometries) geometry.dispose();
      this.remoteAvatars.delete(id);
    }
  }
}
