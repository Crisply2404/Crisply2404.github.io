import RAPIER from '@dimforge/rapier2d-compat';
import type { LetterState } from './page-play-state';

export const pagePhysicsReady = RAPIER.init();

interface Letter {
  element: HTMLSpanElement | undefined;
  segment: string;
  group: Group;
  section: HTMLElement | null;
  header: boolean;
  action: HTMLElement | null;
  range: Range;
  body: RAPIER.RigidBody;
  collider: RAPIER.Collider;
  origin: { x: number; y: number };
  width: number;
  height: number;
  // 最近一次读到的位置。睡着的字位置不变，不必每次都去物理世界里读。
  x: number;
  y: number;
  angle: number;
  transform: string;
}

// 同一个元素里直接写着的文字。原文一直显示着，球走近或者其中有字被碰动时，才换成一个个能动的字。
interface Group {
  source: HTMLElement;
  style: Record<'font' | 'letterSpacing' | 'textTransform' | 'textDecoration' | 'textUnderlineOffset', string>;
  letters: Letter[];
  left: number;
  top: number;
  right: number;
  bottom: number;
  converted: boolean;
}

// 球每一小步最多移动的距离（像素）。球的直径是 24，比这个大得多，不会穿过任何文字。
const substepDistance = 3;
// 球离一段文字的外框这么近时，把这段文字换成能动的字。
const convertMargin = 90;

export class PageLetters {
  private readonly world = new RAPIER.World({ x: 0, y: 0 });
  private readonly ball = this.world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased());
  private readonly ballCollider = this.world.createCollider(RAPIER.ColliderDesc.ball(12).setFriction(0.4), this.ball);
  private readonly overlay = document.createElement('div');
  private readonly letters: Letter[] = [];
  private readonly groups: Group[] = [];
  private readonly byHandle = new Map<number, Letter>();
  private readonly headerLetters: Letter[] = [];
  private readonly sectionLetters: Letter[] = [];
  private readonly sectionInert = new Map<HTMLElement, boolean>();
  private readonly segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
  private firstStep = true;
  private scroll = window.scrollY;
  // 量文字位置时的滚动距离；页首文字的外框按这个滚动距离记录。
  private measuredScroll = window.scrollY;
  private bottomValue = 0;

  public constructor(private readonly shell: HTMLElement, saved: LetterState[] = [],
    private readonly onSelect: (element: HTMLElement) => void = () => undefined) {
    this.world.integrationParameters.contact_natural_frequency = 120;
    this.overlay.className = 'page-letter-layer';
    this.overlay.setAttribute('aria-hidden', 'true');
    const walker = document.createTreeWalker(shell, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    while (walker.nextNode()) {
      const node = walker.currentNode as Text;
      if (node.parentElement?.closest('script, style, .entrance-ball, .page-letter-layer')) continue;
      if (node.textContent?.trim() && !node.parentElement?.closest('[hidden]')) nodes.push(node);
    }
    // 只读不写：读完所有字的位置和样式以后再改页面，否则浏览器要为每个字重新排一次版。
    const bounds = shell.getBoundingClientRect();
    const groups = new Map<HTMLElement, Group>();
    for (const node of nodes) {
      const source = node.parentElement!;
      let group = groups.get(source);
      if (!group) {
        const style = getComputedStyle(source);
        group = { source, letters: [], left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, converted: false,
          style: { font: style.font, letterSpacing: style.letterSpacing, textTransform: style.textTransform,
            textDecoration: style.textDecoration, textUnderlineOffset: style.textUnderlineOffset } };
        groups.set(source, group);
        this.groups.push(group);
      }
      for (const { segment, index } of this.segmenter.segment(node.textContent!)) {
        if (!segment.trim()) continue;
        const range = document.createRange();
        range.setStart(node, index); range.setEnd(node, index + segment.length);
        const rect = range.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const origin = { x: rect.left - bounds.left + rect.width / 2, y: rect.top - bounds.top + rect.height / 2 };
        const state = saved[this.letters.length] ?? { x: 0, y: 0, angle: 0 };
        // 字一开始是睡着的，被球或别的字碰到才醒来；睡着的字不参与计算，也不用重画。
        const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic()
          .setTranslation(origin.x + state.x, origin.y + state.y).setRotation(state.angle)
          .setLinearDamping(10).setAngularDamping(8).setCcdEnabled(true).setSleeping(true));
        const collider = this.world.createCollider(RAPIER.ColliderDesc.cuboid(Math.max(rect.width / 2 - 0.5, 0.5),
          Math.max(rect.height / 2 - 2, 0.5)).setMass(1).setRestitution(0.05).setFriction(0.4), body);
        const letter: Letter = { element: undefined, segment, group, section: source.closest<HTMLElement>('.work-panel'),
          header: Boolean(source.closest('.site-header')), action: source.closest<HTMLElement>('a, button'), range, body, collider,
          origin, width: rect.width, height: rect.height, x: origin.x + state.x, y: origin.y + state.y, angle: state.angle, transform: '' };
        this.letters.push(letter);
        group.letters.push(letter);
        this.byHandle.set(body.handle, letter);
        if (letter.header) this.headerLetters.push(letter);
        if (letter.section) this.sectionLetters.push(letter);
        this.includeInGroup(group, letter);
      }
    }
    shell.append(this.overlay);
    // 上次离开时已经被撞开的字，一开始就换好。
    for (const group of this.groups) {
      if (group.letters.some(({ x, y, angle, origin }) => x !== origin.x || y !== origin.y || angle !== 0)) this.convert(group);
    }
    this.updateBottom();
  }

  public step(center: { x: number; y: number }, enabled: boolean): void {
    const scroll = window.scrollY;
    const delta = scroll - this.scroll;
    if (delta) for (const letter of this.headerLetters) {
      letter.origin.y += delta;
      letter.y += delta;
      letter.body.setTranslation({ x: letter.x, y: letter.y }, false);
    }
    this.scroll = scroll;
    this.ballCollider.setEnabled(enabled);
    if (this.firstStep) {
      this.ball.setTranslation(center, false);
      this.firstStep = false;
    }
    // 展开的项目列表收起时，里面的字不再参与碰撞。只在状态变化时才改。
    for (const letter of this.sectionLetters) {
      const inert = Boolean(letter.section!.inert);
      if (this.sectionInert.get(letter.section!) !== inert) {
        for (const other of this.sectionLetters) if (other.section === letter.section) other.collider.setEnabled(!inert);
        this.sectionInert.set(letter.section!, inert);
      }
    }
    if (enabled) {
      // 页首的文字固定在屏幕上，用屏幕位置判断；其余用页面位置。
      for (const group of this.groups) {
        if (group.converted) continue;
        const y = group.letters[0].header ? center.y - (scroll - this.measuredScroll) : center.y;
        if (center.x > group.left - convertMargin && center.x < group.right + convertMargin
          && y > group.top - convertMargin && y < group.bottom + convertMargin) this.convert(group);
      }
    }
    const previous = this.ball.translation();
    const distance = Math.hypot(center.x - previous.x, center.y - previous.y);
    const substeps = Math.max(1, Math.ceil(distance / substepDistance));
    this.world.timestep = 1 / (60 * substeps);
    for (let step = 1; step <= substeps; step += 1) {
      this.ball.setNextKinematicTranslation({ x: previous.x + (center.x - previous.x) * step / substeps,
        y: previous.y + (center.y - previous.y) * step / substeps });
      this.world.step();
    }
    // 只重画还在动的字；页首的字随滚动移动，项目列表的字随展开的透明度变化，这两类数量很少，每次都画。
    const moving: Letter[] = [];
    this.world.forEachActiveRigidBody((body) => { const letter = this.byHandle.get(body.handle); if (letter) moving.push(letter); });
    for (const letter of moving) if (!letter.group.converted) this.convert(letter.group);
    if (delta) moving.push(...this.headerLetters);
    moving.push(...this.sectionLetters);
    this.paint(moving);
    if (moving.length) this.updateBottom();
  }

  public relocateBall(center: { x: number; y: number }): void {
    this.ball.setTranslation(center, false);
    this.ball.setNextKinematicTranslation(center);
  }

  public resize(): void {
    const states = this.snapshot();
    // 先读完所有位置和样式，再统一写入。
    const bounds = this.shell.getBoundingClientRect();
    const rects = this.letters.map((letter) => letter.range.getBoundingClientRect());
    this.measuredScroll = window.scrollY;
    for (const group of this.groups) {
      const style = getComputedStyle(group.source);
      group.style = { font: style.font, letterSpacing: style.letterSpacing, textTransform: style.textTransform,
        textDecoration: style.textDecoration, textUnderlineOffset: style.textUnderlineOffset };
      Object.assign(group, { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
    }
    this.letters.forEach((letter, index) => {
      const rect = rects[index];
      letter.origin = { x: rect.left - bounds.left + rect.width / 2, y: rect.top - bounds.top + rect.height / 2 };
      letter.width = rect.width;
      letter.height = rect.height;
      letter.collider.setShape(new RAPIER.Cuboid(Math.max(rect.width / 2 - 0.5, 0.5), Math.max(rect.height / 2 - 2, 0.5)));
      const state = states[index] ?? { x: 0, y: 0, angle: 0 };
      letter.x = letter.origin.x + state.x; letter.y = letter.origin.y + state.y;
      letter.body.setTranslation({ x: letter.x, y: letter.y }, false);
      this.includeInGroup(letter.group, letter);
      if (letter.element) this.styleElement(letter);
    });
    this.paint(this.letters);
    this.updateBottom();
  }

  public snapshot(): LetterState[] {
    return this.letters.map(({ x, y, angle, origin }) => ({ x: x - origin.x, y: y - origin.y, angle }));
  }

  // 某个元素里的文字离开原位的平均距离，单位是像素。
  public displacement(source: HTMLElement): number {
    const letters = this.letters.filter((letter) => source.contains(letter.group.source));
    if (!letters.length) return 0;
    return letters.reduce((sum, { x, y, origin }) => sum + Math.hypot(x - origin.x, y - origin.y), 0) / letters.length;
  }

  public get bottom(): number { return this.bottomValue; }

  public destroy(): void {
    for (const group of this.groups) if (group.converted) group.source.classList.remove('page-text-source');
    this.overlay.remove();
    this.world.free();
  }

  private includeInGroup(group: Group, letter: Letter): void {
    group.left = Math.min(group.left, letter.origin.x - letter.width / 2);
    group.right = Math.max(group.right, letter.origin.x + letter.width / 2);
    group.top = Math.min(group.top, letter.origin.y - letter.height / 2);
    group.bottom = Math.max(group.bottom, letter.origin.y + letter.height / 2);
  }

  // 把一段原文换成能动的字。原文的颜色会传给里面的子元素，所以里面的文字也一起换。
  private convert(group: Group): void {
    if (group.converted) return;
    const fragment = document.createDocumentFragment();
    const created: Letter[] = [];
    for (const other of this.groups) {
      if (other.converted || (other !== group && !group.source.contains(other.source))) continue;
      other.converted = true;
      for (const letter of other.letters) {
        const element = document.createElement('span');
        element.className = 'page-letter';
        element.textContent = letter.segment;
        letter.element = element;
        this.styleElement(letter);
        element.classList.toggle('page-header-letter', letter.header);
        const { action } = letter;
        if (action) {
          element.classList.add('page-link-letter');
          element.addEventListener('pointerenter', (event) => {
            if (event.pointerType === 'touch') return;
            if (other.source.closest('[inert]')) return;
            action.classList.add('letter-hover');
            this.onSelect(action);
          });
          element.addEventListener('pointerleave', () => action.classList.remove('letter-hover'));
          element.addEventListener('click', () => { if (!other.source.closest('[inert]')) action.click(); });
        }
        fragment.append(element);
        created.push(letter);
      }
      other.source.classList.add('page-text-source');
    }
    this.overlay.append(fragment);
    this.paint(created);
  }

  private styleElement(letter: Letter): void {
    Object.assign(letter.element!.style, { ...letter.group.style, lineHeight: `${letter.height}px`, color: '#fff',
      width: `${letter.width}px`, height: `${letter.height}px` });
  }

  private paint(letters: readonly Letter[]): void {
    if (!letters.length) return;
    const scroll = window.scrollY;
    const opacities = new Map<HTMLElement, string>();
    for (const letter of letters) {
      const position = letter.body.translation();
      letter.x = position.x; letter.y = position.y; letter.angle = letter.body.rotation();
      const { element, section } = letter;
      if (!element) continue;
      if (section) {
        let opacity = opacities.get(section);
        if (opacity === undefined) { opacity = getComputedStyle(section).opacity; opacities.set(section, opacity); }
        element.hidden = Boolean(section.inert && Number(opacity) < 0.001);
        element.style.opacity = opacity;
      }
      const transform = `translate(${letter.x - letter.width / 2}px, ${letter.y - letter.height / 2 - (letter.header ? scroll : 0)}px) rotate(${letter.angle}rad)`;
      if (letter.transform !== transform) { element.style.transform = transform; letter.transform = transform; }
      if (letter.action) {
        const moved = Math.hypot(letter.x - letter.origin.x, letter.y - letter.origin.y) > 0.5 || Math.abs(letter.angle) > 0.01;
        const events = moved && !section?.inert ? 'auto' : 'none';
        if (element.style.pointerEvents !== events) element.style.pointerEvents = events;
      }
    }
  }

  private updateBottom(): void {
    this.bottomValue = this.letters.reduce((height, letter) => letter.header || letter.section?.inert
      ? height : Math.max(height, letter.y + letter.height), 0);
  }
}
