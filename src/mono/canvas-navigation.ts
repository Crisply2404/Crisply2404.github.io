import * as THREE from 'three';

interface PointerState { position: THREE.Vector2; start: THREE.Vector2 }
export interface ViewGesture { previousCenter: THREE.Vector2; center: THREE.Vector2; scale: number }

// 画布上的触摸：单指点按寻路，双指缩放和平移。手机上从自己的球开始拖动是摇杆：
// 手指离开起点多远、往哪边，onStick 就收到那段屏幕上的位移，松手时收到 undefined；没拖动就松手仍算点按。
export class CanvasNavigation {
  private readonly pointers = new Map<number, PointerState>();
  private readonly abort = new AbortController();
  private gestureUsed = false;
  private stick: { id: number; start: THREE.Vector2; moved: boolean } | undefined;

  public constructor(private readonly canvas: HTMLCanvasElement, onTap: (point: THREE.Vector2) => void,
    onGesture: (gesture: ViewGesture) => void, isOnBall: (point: THREE.Vector2) => boolean = () => false,
    private readonly onStick: (offset: THREE.Vector2 | undefined) => void = () => undefined) {
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || (event.pointerType !== 'touch' && this.pointers.size)) return;
      const position = new THREE.Vector2(event.clientX, event.clientY);
      canvas.setPointerCapture(event.pointerId); event.preventDefault();
      if (event.pointerType === 'touch' && !this.stick && !this.pointers.size && isOnBall(position)) {
        this.stick = { id: event.pointerId, start: position, moved: false };
        return;
      }
      this.pointers.set(event.pointerId, { position, start: position.clone() });
      if (this.pointers.size > 1) this.gestureUsed = true;
    }, { signal: this.abort.signal });
    canvas.addEventListener('pointermove', (event) => {
      const position = new THREE.Vector2(event.clientX, event.clientY);
      if (this.stick?.id === event.pointerId) {
        if (position.distanceTo(this.stick.start) > 10) this.stick.moved = true;
        if (this.stick.moved) this.onStick(position.clone().sub(this.stick.start));
        event.preventDefault();
        return;
      }
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      const before = this.pair();
      pointer.position.copy(position);
      if (pointer.position.distanceTo(pointer.start) > 10) this.gestureUsed = true;
      const after = this.pair();
      if (before && after && before.distance > 0 && after.distance > 0) {
        onGesture({ previousCenter: before.center, center: after.center, scale: after.distance / before.distance });
      }
      event.preventDefault();
    }, { signal: this.abort.signal });
    canvas.addEventListener('pointerup', (event) => {
      const position = new THREE.Vector2(event.clientX, event.clientY);
      if (this.stick?.id === event.pointerId) {
        const tapped = !this.stick.moved;
        this.releaseStick();
        if (tapped) onTap(position);
        return;
      }
      const pointer = this.pointers.get(event.pointerId);
      if (!pointer) return;
      if (!this.gestureUsed && this.pointers.size === 1 && pointer.start.distanceTo(position) <= 10) onTap(position);
      this.pointers.delete(event.pointerId);
      if (!this.pointers.size) this.gestureUsed = false;
    }, { signal: this.abort.signal });
    for (const type of ['pointercancel', 'lostpointercapture']) canvas.addEventListener(type, (event) => {
      const id = (event as PointerEvent).pointerId;
      if (this.stick?.id === id) { this.releaseStick(); return; }
      this.pointers.delete(id);
      this.gestureUsed = this.pointers.size > 0;
    }, { signal: this.abort.signal });
  }

  public reset(): void {
    for (const id of this.pointers.keys()) if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    if (this.stick && this.canvas.hasPointerCapture(this.stick.id)) this.canvas.releasePointerCapture(this.stick.id);
    this.pointers.clear(); this.gestureUsed = false;
    this.releaseStick();
  }

  public dispose(): void { this.reset(); this.abort.abort(); }

  private releaseStick(): void {
    if (!this.stick) return;
    this.stick = undefined;
    this.onStick(undefined);
  }

  private pair(): { center: THREE.Vector2; distance: number } | undefined {
    if (this.pointers.size !== 2) return;
    const [first, second] = [...this.pointers.values()].map((pointer) => pointer.position);
    return { center: first.clone().add(second).multiplyScalar(0.5), distance: first.distanceTo(second) };
  }
}
