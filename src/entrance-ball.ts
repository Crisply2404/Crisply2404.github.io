import * as THREE from 'three';
import { CONFIG, PHYSICS, VIEWPORT, movementDirection } from './mono/config';
import { VisualBuilder } from './mono/objects';
import { MonoRenderer } from './mono/renderer';
import { GameCursor, cursorRestitution } from './mono/game-cursor';
import { PlayerState } from './mono/physics';
import { PageLetters } from './page-letters';
import { readPagePlayState, savePagePlayState } from './page-play-state';
import { pointerPosition } from './pointer-position';
import { HiddenKey, hasKey, showKeyInHeader } from './key';
export { pagePhysicsReady } from './page-letters';

export class EntranceBall {
  private readonly canvas = document.createElement('canvas');
  private readonly objects = document.createElement('div');
  private readonly workGuide: HTMLDivElement | undefined;
  private readonly rendering = new MonoRenderer(this.canvas, true);
  private readonly builder = new VisualBuilder(this.rendering);
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  private readonly viewCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 5000);
  private readonly ball = this.builder.createPlayerMesh();
  private readonly listeners = new AbortController();
  private readonly resizeObserver = new ResizeObserver(() => this.resize());
  private readonly cursor = new GameCursor();
  private readonly letters: PageLetters;
  private readonly shell: HTMLElement;
  private readonly rows: HTMLElement[];
  private touchDrag: { id: number; offset: THREE.Vector2 } | undefined;
  private hiddenKey: HiddenKey | undefined;
  private titleElement: HTMLElement | undefined;
  private readonly keys = new Set<string>();
  private readonly player = new PlayerState();
  private readonly position = this.player.pos;
  private readonly velocity = this.player.vel;
  private readonly shards = new THREE.Group();
  private readonly pushed = new THREE.Vector2();
  private readonly screenOffset = new THREE.Vector2();
  private readonly strikeVelocity = new THREE.Vector2();
  private readonly shardMotion: { piece: THREE.Mesh; angle: number; distance: number; spin: number }[] = [];
  private selectedRow: HTMLElement;
  private animationFrame = 0;
  private previousTime = performance.now();
  private accumulator = 0;
  private targetAngle = Math.PI / 4;
  private cameraAngle = Math.PI / 4;
  private brokenAt: number | undefined;
  private displaced = false;
  private jumpPressed = false;
  private unitsPerPixel = CONFIG.playerRadius * 2 / 24;
  private cursorBlocked = false;
  private lastCursorPosition = new THREE.Vector2(Number.NaN, Number.NaN);
  private lastPointerTime = 0;

  public constructor(private readonly root: HTMLElement) {
    this.rows = root.matches('.entrance-list') ? [...root.querySelectorAll<HTMLElement>('.entry-row')] : [];
    if (!this.rows.length) {
      const heading = root.querySelector<HTMLElement>('h1, h2, h3, h4, h5, h6');
      if (!heading) throw new Error('Page title is unavailable');
      this.rows = [heading];
    }
    const saved = readPagePlayState();
    const panel = root.querySelector<HTMLElement>('.work-panel');
    if (panel && saved?.workOpen) {
      panel.classList.add('is-open');
      panel.inert = false;
      root.querySelector('.work-toggle')!.setAttribute('aria-expanded', 'true');
    }
    this.selectedRow = this.rows[Math.min(saved?.selected ?? 0, this.rows.length - 1)];
    this.shell = root.closest<HTMLElement>('.site-shell')!;
    this.canvas.className = 'entrance-ball';
    this.canvas.classList.toggle('touch-ball', navigator.maxTouchPoints > 0);
    this.canvas.setAttribute('aria-hidden', 'true');
    this.objects.className = 'page-objects';
    if (panel) {
      this.workGuide = document.createElement('div');
      this.workGuide.className = 'work-guide';
      this.workGuide.setAttribute('aria-hidden', 'true');
      this.objects.append(this.workGuide);
    }
    this.objects.append(this.canvas, this.cursor.canvas);
    root.append(this.objects);
    this.camera.position.z = 1000;
    this.scene.add(this.ball, this.shards);
    this.shards.visible = false;
    for (const row of this.rows) {
      const select = (): void => {
        this.selectRow(row);
      };
      row.addEventListener('pointerenter', (event) => {
        if (event.pointerType !== 'touch') select();
      }, { signal: this.listeners.signal });
      row.addEventListener('focus', select, { signal: this.listeners.signal });
    }
    window.addEventListener('keydown', this.keyDown, { signal: this.listeners.signal });
    window.addEventListener('keyup', this.keyUp, { signal: this.listeners.signal });
    window.addEventListener('blur', this.clearInput, { signal: this.listeners.signal });
    window.addEventListener('blur', this.cancelTouchDrag, { signal: this.listeners.signal });
    window.addEventListener('resize', this.resize, { signal: this.listeners.signal });
    window.addEventListener('pointermove', this.pointerMove, { signal: this.listeners.signal });
    document.addEventListener('pointerleave', this.pointerLeave, { signal: this.listeners.signal });
    document.addEventListener('visibilitychange', this.clearInput, { signal: this.listeners.signal });
    document.addEventListener('visibilitychange', this.cancelTouchDrag, { signal: this.listeners.signal });
    this.shell.addEventListener('pointerdown', this.pointerDown, { signal: this.listeners.signal });
    this.shell.addEventListener('pointerup', this.pointerUp, { signal: this.listeners.signal });
    this.shell.addEventListener('pointercancel', this.cancelTouchDrag, { signal: this.listeners.signal });
    this.canvas.addEventListener('lostpointercapture', this.cancelTouchDrag, { signal: this.listeners.signal });
    this.resize();
    this.letters = new PageLetters(this.shell, saved?.letters, (element) => {
      if (this.rows.includes(element)) this.selectRow(element);
    });
    const title = this.shell.querySelector<HTMLElement>('.site-header .site-title');
    if (root.matches('.entrance-list') && title && !hasKey()) { this.hiddenKey = new HiddenKey(title); this.titleElement = title; }
    showKeyInHeader();
    if (saved) { this.screenOffset.set(saved.ball.x, saved.ball.y); this.displaced = true; this.placeBall(); }
    this.resizeObserver.observe(root);
    this.updateWorkGuide();
    if (pointerPosition) {
      this.cursor.move(pointerPosition.x, pointerPosition.y);
      this.lastCursorPosition.set(pointerPosition.x, pointerPosition.y);
      document.body.classList.add('list-cursor-mode');
    }
    this.animationFrame = requestAnimationFrame(this.frame);
  }

  public toggleWork(button: HTMLButtonElement): void {
    const panel = this.root.querySelector<HTMLElement>('.work-panel')!;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', String(open));
    if (!open && panel.contains(this.selectedRow)) this.selectRow(button);
    panel.inert = !open;
    panel.classList.toggle('is-open', open);
    this.letters.resize();
  }

  public destroy(): void {
    savePagePlayState({ selected: this.rows.indexOf(this.selectedRow),
      ball: { x: this.screenOffset.x + this.pushed.x, y: this.screenOffset.y + this.pushed.y }, letters: this.letters.snapshot(),
      workOpen: this.root.querySelector('.work-toggle')?.getAttribute('aria-expanded') === 'true' });
    this.cancelTouchDrag();
    this.listeners.abort();
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.letters.destroy(); this.hiddenKey?.destroy();
    const geometries = new Set<THREE.BufferGeometry>();
    this.scene.traverse((object) => { if (object instanceof THREE.Mesh) geometries.add(object.geometry); });
    for (const geometry of geometries) geometry.dispose();
    this.builder.dispose();
    this.rendering.dispose();
    this.cursor.destroy();
    document.body.classList.remove('list-cursor-mode');
    this.canvas.remove();
    this.objects.remove();
  }

  private readonly resize = (): void => {
    const width = this.canvas.clientWidth, height = this.canvas.clientHeight;
    const unitsPerPixel = CONFIG.playerRadius * 2 / 24;
    this.camera.left = -width * unitsPerPixel / 2;
    this.camera.right = -this.camera.left;
    this.camera.top = height * unitsPerPixel / 2;
    this.camera.bottom = -this.camera.top;
    this.camera.updateProjectionMatrix();
    this.viewCamera.top = 400;
    this.viewCamera.bottom = -400;
    this.viewCamera.left = -400 * innerWidth / innerHeight;
    this.viewCamera.right = -this.viewCamera.left;
    this.viewCamera.updateProjectionMatrix();
    this.rendering.resize(width, height);
    this.rendering.render(this.scene, this.camera);
    if (this.displaced) this.placeBall();
    else this.canvas.style.transform = `translate(0, ${this.baseY()}px)`;
    this.letters?.resize();
    this.letters?.relocateBall(this.documentCenter());
  };

  private returnToAnchor(): void {
    this.cancelTouchDrag();
    this.player.place(new THREE.Vector3());
    this.player.grounded = true;
    this.pushed.set(0, 0);
    this.screenOffset.set(0, 0);
    this.strikeVelocity.set(0, 0);
    this.displaced = false;
    this.canvas.getBoundingClientRect();
    this.canvas.style.transition = '';
    this.canvas.style.transform = `translate(0, ${this.baseY()}px)`;
    if (this.letters) this.letters.relocateBall(this.documentCenter());
  }

  private selectRow(row: HTMLElement): void {
    if (row.closest('[inert]')) return;
    if (this.selectedRow === row) return;
    this.selectedRow = row;
    this.clearInput();
    this.returnToAnchor();
  }

  private baseY(): number {
    const title = this.selectedRow.getBoundingClientRect();
    const root = this.root.getBoundingClientRect();
    return title.top - root.top + (title.height - this.canvas.clientHeight) / 2;
  }

  private updateWorkGuide(): void {
    if (!this.workGuide) return;
    const work = this.root.querySelector<HTMLElement>('.work-toggle')!.getBoundingClientRect();
    const panel = this.root.querySelector<HTMLElement>('.work-panel')!;
    const last = panel.querySelector<HTMLElement>('.work-project:last-child')!.getBoundingClientRect();
    const top = work.top + work.height / 2;
    const height = Math.max(0, work.height / 2 + panel.getBoundingClientRect().height - last.height / 2);
    const headerBottom = this.shell.querySelector<HTMLElement>('.site-header')!.getBoundingClientRect().bottom;
    this.workGuide.style.top = `${top - this.root.getBoundingClientRect().top}px`;
    this.workGuide.style.height = `${height}px`;
    this.workGuide.style.opacity = getComputedStyle(panel).opacity;
    this.workGuide.style.clipPath = `inset(${Math.max(0, headerBottom - top)}px 0 0)`;
  }

  private readonly keyDown = (event: KeyboardEvent): void => {
    if (this.touchDrag) return;
    if (event.repeat) return;
    const key = event.key.toLowerCase();
    if (!['w', 'a', 's', 'd', 'q', 'e', 'arrowleft', 'arrowright', ' ', 'r'].includes(key)) return;
    event.preventDefault();
    if (key === 'q' || key === 'arrowleft') this.targetAngle += Math.PI / 2;
    else if (key === 'e' || key === 'arrowright') this.targetAngle -= Math.PI / 2;
    else if (key === 'r') this.respawn();
    else if (key === ' ') {
      this.player.jump(true, this.jumpPressed);
      this.jumpPressed = true;
      this.displaced = true;
    }
    else this.keys.add(key);
  };

  private readonly keyUp = (event: KeyboardEvent): void => {
    const key = event.key.toLowerCase();
    this.keys.delete(key);
    if (key === ' ') {
      this.player.jump(false, this.jumpPressed);
      this.jumpPressed = false;
    }
  };

  private readonly clearInput = (): void => { this.keys.clear(); this.jumpPressed = false; this.player.jumpBuffer = 0; };

  private readonly frame = (now: number): void => {
    const delta = Math.min((now - this.previousTime) / 1000, 0.1);
    this.previousTime = now;
    this.accumulator += delta;
    const previousAngle = this.cameraAngle;
    this.cameraAngle = THREE.MathUtils.damp(this.cameraAngle, this.targetAngle, 18, delta);
    this.velocity.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.cameraAngle - previousAngle);
    this.viewCamera.position.set(Math.sin(this.cameraAngle) * VIEWPORT.cameraDistance, VIEWPORT.cameraHeight,
      Math.cos(this.cameraAngle) * VIEWPORT.cameraDistance);
    this.viewCamera.lookAt(0, 0, 0);
    this.viewCamera.updateMatrixWorld();
    this.cursor.setAngle(this.cameraAngle);
    // 一帧最多补三步。卡住的一帧不会让下一帧补更多步、越补越慢。
    this.accumulator = Math.min(this.accumulator, 3 / 60);
    while (this.accumulator >= 1 / 60) { this.step(); this.accumulator -= 1 / 60; }
    if (this.brokenAt !== undefined) this.animateShards(now);
    this.updateWorkGuide();
    this.animationFrame = requestAnimationFrame(this.frame);
  };

  private step(): void {
    if (this.brokenAt !== undefined) { this.letters.step(this.documentCenter(), false); return; }
    const previousPosition = this.position.clone();
    this.player.consumeJump();
    const x = Number(this.keys.has('d')) - Number(this.keys.has('a'));
    const z = Number(this.keys.has('s')) - Number(this.keys.has('w'));
    if (x || z) {
      const [worldX, worldZ] = movementDirection(x, z, this.cameraAngle, 2);
      this.velocity.add(new THREE.Vector3(worldX, 0, worldZ).normalize().multiplyScalar(CONFIG.moveSpeed));
      this.displaced = true;
    }
    this.velocity.x *= CONFIG.friction;
    this.velocity.z *= CONFIG.friction;
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    if (speed > CONFIG.maxSpeed) { this.velocity.x *= CONFIG.maxSpeed / speed; this.velocity.z *= CONFIG.maxSpeed / speed; }
    this.velocity.y -= CONFIG.gravity;
    this.position.add(this.velocity);
    this.player.grounded = this.position.y <= 0;
    if (this.player.grounded) {
      this.position.y = this.velocity.y = 0;
      this.player.coyoteTime = PHYSICS.coyoteFrames;
    } else if (this.player.coyoteTime > 0) this.player.coyoteTime -= 1;
    this.player.consumeJump();
    if (this.player.jumpBuffer > 0) this.player.jumpBuffer -= 1;
    const motion = this.position.clone().sub(previousPosition);
    const right = new THREE.Vector3().setFromMatrixColumn(this.viewCamera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.viewCamera.matrixWorld, 1);
    this.screenOffset.x += motion.dot(right) / this.unitsPerPixel;
    this.screenOffset.y -= motion.dot(up) / this.unitsPerPixel;
    this.strikeVelocity.multiplyScalar(CONFIG.friction);
    this.screenOffset.add(this.strikeVelocity);
    if (this.displaced) this.placeBall();
    this.collideCursor();
    this.letters.step(this.documentCenter(), this.brokenAt === undefined);
    if (this.hiddenKey && this.titleElement) this.hiddenKey.update(this.letters.displacement(this.titleElement), this.ballCenter());
    const requiredHeight = Math.ceil(Math.max(innerHeight, this.documentCenter().y + 48, this.letters.bottom + 48));
    if (requiredHeight > this.shell.offsetHeight) this.shell.style.minHeight = `${requiredHeight}px`;
  }

  private placeBall(): void {
    const x = this.screenOffset.x + this.pushed.x;
    const y = this.screenOffset.y + this.pushed.y;
    const bounds = this.root.getBoundingClientRect();
    const baseLeft = bounds.left + this.canvas.offsetLeft;
    const displayedX = THREE.MathUtils.clamp(x, 16 - baseLeft, innerWidth - 48 - baseLeft);
    this.screenOffset.x += displayedX - x;
    const displayedY = this.baseY() + y;
    this.canvas.style.transition = 'none';
    this.canvas.style.transform = `translate(${displayedX}px, ${displayedY}px)`;
  }

  private readonly pointerMove = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') {
      this.cursor.hide();
      document.body.classList.remove('list-cursor-mode');
      if (this.touchDrag?.id === event.pointerId) {
        event.preventDefault();
        this.moveTouchDrag(event);
      }
      return;
    }
    const target = new THREE.Vector2(event.clientX, event.clientY);
    const previous = this.lastCursorPosition;
    const distance = Number.isFinite(previous.x) ? previous.distanceTo(target) : 0;
    const elapsed = this.lastPointerTime ? Math.max((event.timeStamp - this.lastPointerTime) / 1000, 1 / 240) : 0;
    const cursorVelocity = elapsed && Number.isFinite(previous.x)
      ? target.clone().sub(previous).divideScalar(elapsed * 60) : new THREE.Vector2();
    const steps = Math.max(1, Math.ceil(distance / 4));
    const start = Number.isFinite(previous.x) ? previous.clone() : target;
    for (let index = 1; index <= steps; index += 1) {
      const point = start.clone().lerp(target, index / steps);
      this.cursor.move(point.x, point.y);
      document.body.classList.add('list-cursor-mode');
      this.collideCursor(cursorVelocity);
    }
    this.lastCursorPosition.copy(target);
    this.lastPointerTime = event.timeStamp;
    if (this.cursorBlocked && !this.cursor.contact(this.ballCenter())) {
      this.cursorBlocked = false;
    }
  };

  private readonly pointerDown = (event: PointerEvent): void => {
    if (event.pointerType !== 'touch') return;
    if (this.touchDrag) { this.cancelTouchDrag(); return; }
    if (!event.isPrimary) return;
    if (event.target !== this.canvas || this.brokenAt !== undefined || !window.getSelection()?.isCollapsed) return;
    if (this.ballCenter().distanceTo(new THREE.Vector2(event.clientX, event.clientY)) > 16) return;
    this.touchDrag = { id: event.pointerId,
      offset: this.ballCenter().sub(new THREE.Vector2(event.clientX, event.clientY)) };
    this.canvas.setPointerCapture(event.pointerId);
    this.clearInput();
    this.player.place(new THREE.Vector3());
    this.player.grounded = true;
    this.strikeVelocity.set(0, 0);
    event.preventDefault();
  };

  private readonly pointerUp = (event: PointerEvent): void => {
    if (this.touchDrag?.id !== event.pointerId) return;
    event.preventDefault();
    this.moveTouchDrag(event);
    this.cancelTouchDrag();
  };

  private moveTouchDrag(event: PointerEvent): void {
    const target = new THREE.Vector2(event.clientX, event.clientY).add(this.touchDrag!.offset);
    const bounds = this.root.getBoundingClientRect();
    this.screenOffset.set(target.x - bounds.left - this.canvas.offsetLeft - this.canvas.clientWidth / 2 - this.pushed.x,
      target.y - bounds.top - this.baseY() - this.canvas.clientHeight / 2 - this.pushed.y);
    this.displaced = true;
    this.clearInput();
    this.placeBall();
    this.letters.step(this.documentCenter(), true);
  }

  private readonly cancelTouchDrag = (): void => {
    const drag = this.touchDrag;
    this.touchDrag = undefined;
    if (drag && this.canvas.hasPointerCapture(drag.id)) this.canvas.releasePointerCapture(drag.id);
  };

  private readonly pointerLeave = (): void => {
    this.cursor.hide();
    document.body.classList.remove('list-cursor-mode');
    this.lastCursorPosition.set(Number.NaN, Number.NaN);
    this.lastPointerTime = 0;
    this.cursorBlocked = false;
  };

  private ballCenter(): THREE.Vector2 {
    const bounds = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
  }

  private documentCenter(): THREE.Vector2 {
    const point = this.ballCenter();
    const bounds = this.shell.getBoundingClientRect();
    return point.sub(new THREE.Vector2(bounds.left, bounds.top));
  }

  private collideCursor(cursorVelocity = new THREE.Vector2()): void {
    if (this.brokenAt !== undefined) return;
    const contact = this.cursor.contact(this.ballCenter());
    if (!contact) return;
    this.cursorBlocked = true;
    if (contact.kind === 'spike') {
      this.brokenAt = performance.now();
      this.createShards();
      this.ball.visible = false;
      this.shards.visible = true;
      this.canvas.classList.add('is-broken');
      this.clearInput();
      return;
    }
    this.pushed.addScaledVector(contact.normal, -contact.distance);
    this.displaced = true;
    const right = new THREE.Vector3().setFromMatrixColumn(this.viewCamera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.viewCamera.matrixWorld, 1);
    const ballVelocity = new THREE.Vector2(this.velocity.dot(right) / this.unitsPerPixel,
      -this.velocity.dot(up) / this.unitsPerPixel).add(this.strikeVelocity);
    const closingSpeed = cursorVelocity.clone().sub(ballVelocity).dot(contact.normal);
    if (closingSpeed > 0) this.strikeVelocity.addScaledVector(contact.normal, closingSpeed * (cursorVelocity.lengthSq() ? 1 + cursorRestitution : 1));
    this.placeBall();
    const remaining = this.cursor.contact(this.ballCenter());
    if (remaining?.kind === 'block' && remaining.distance < -0.00001) {
      this.pushed.y += this.cursor.verticalSeparation(this.ballCenter());
      this.placeBall();
    }
  }

  private respawn(): void {
    const center = this.ballCenter();
    const rows = this.rows.filter((row) => !row.closest('[inert]'));
    this.selectedRow = rows.reduce((nearest, row) => {
      const distance = (item: HTMLElement): number => {
        const bounds = item.getBoundingClientRect();
        return Math.abs(bounds.top + bounds.height / 2 - center.y);
      };
      return distance(row) < distance(nearest) ? row : nearest;
    }, rows[0]);
    this.brokenAt = undefined;
    this.ball.visible = true;
    this.shards.visible = false;
    this.canvas.classList.remove('is-broken');
    this.clearInput();
    this.returnToAnchor();
    this.rendering.render(this.scene, this.camera);
  }

  private animateShards(now: number): void {
    const phase = Math.min((now - this.brokenAt!) / this.shardDuration, 1);
    this.shardMotion.forEach(({ piece, angle, distance, spin }) => {
      const eased = phase * phase * (3 - 2 * phase);
      piece.position.set(Math.cos(angle) * eased * distance, Math.sin(angle) * eased * distance, 0);
      piece.rotation.z = eased * spin;
      piece.scale.setScalar(1 - phase);
    });
    this.rendering.render(this.scene, this.camera);
    if (phase === 1 && !this.cursor.contact(this.ballCenter())) {
      this.cursorBlocked = false;
      this.respawn();
    }
  }

  private shardDuration = 280;

  private createShards(): void {
    for (const piece of this.shards.children) {
      if (piece instanceof THREE.Mesh) piece.geometry.dispose();
    }
    this.shards.clear();
    this.shardMotion.length = 0;
    const count = THREE.MathUtils.randInt(6, 12);
    this.shardDuration = THREE.MathUtils.randFloat(280, 420);
    const weights = Array.from({ length: count }, () => THREE.MathUtils.randFloat(0.5, 1.5));
    const sum = weights.reduce((total, weight) => total + weight, 0);
    let start = Math.random() * Math.PI * 2;
    for (let index = 0; index < count; index += 1) {
      const span = weights[index] / sum * Math.PI * 2;
      const steps = Math.max(3, Math.ceil(span / 0.1));
      const points = Array.from({ length: steps + 1 }, (_, pointIndex) => {
        const angle = start + span * 0.92 * pointIndex / steps;
        return new THREE.Vector3(Math.cos(angle) * CONFIG.playerRadius, Math.sin(angle) * CONFIG.playerRadius, 0);
      });
      start += span;
      const piece = this.builder.createStroke(points.slice(1).map((point, pointIndex) => [points[pointIndex], point]));
      this.shards.add(piece);
      this.shardMotion.push({ piece, angle: THREE.MathUtils.randFloat(0, Math.PI * 2),
        distance: THREE.MathUtils.randFloat(8, 24), spin: THREE.MathUtils.randFloat(-2.8, 2.8) });
    }
  }
}
