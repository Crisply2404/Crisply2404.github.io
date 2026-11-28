import * as THREE from 'three';
import type { PresenceClient } from './presence';
import type { GardenEvent } from './types';
import { gardenLimits, type GardenContent, type GardenEntry } from './presence-rules';
import { gardenLevel, gardenObjects } from './world';

type Keepsake = keyof typeof gardenObjects;
const titles: Record<Keepsake, string> = { letter: '一封信', memories: '回忆', guestbook: '留言本' };

// 秘密花园里的信、回忆和留言本：球滚到那样东西旁边，屏幕上打开对应的一页，走开就合上。
// 内容掉进花园站住以后才向联机服务器要；服务器只给它亲眼看着走进来的连接（见 src/presence-rules.ts）。
export class GardenSecrets {
  private readonly panel = document.createElement('section');
  private state: 'idle' | 'waiting' | 'open' | 'closed' | 'offline' = 'idle';
  private content: GardenContent = { letter: '', memories: [] };
  private guestbook: GardenEntry[] = [];
  private current: Keepsake | undefined;
  private lastWrite = Number.NEGATIVE_INFINITY;
  // 球在花园地面上站住的时刻；站稳一会儿再去要，服务器那边一定已经收到了站在地面上的位置。
  private landedAt: number | undefined;
  private retries = 0;

  public constructor(root: HTMLElement, private readonly presence: PresenceClient) {
    this.panel.className = 'garden-panel'; this.panel.hidden = true;
    this.panel.setAttribute('aria-live', 'polite');
    // 在留言框里打字时，按键不传到游戏，球不会跟着动。
    for (const type of ['keydown', 'keyup']) this.panel.addEventListener(type, (event) => event.stopPropagation());
    root.append(this.panel);
    presence.onGarden = (event) => this.receive(event);
  }

  // 每一帧调用。inGarden 为假时一切收起，下次进花园重新去要。
  public update(position: THREE.Vector3, inGarden: boolean, grounded: boolean): void {
    if (!inGarden) {
      if (this.state !== 'idle') { this.state = 'idle'; this.retries = 0; this.show(undefined); }
      this.landedAt = undefined;
      return;
    }
    const now = performance.now();
    const standing = grounded && Math.abs(position.y - (gardenLevel * 40 + 40.02)) < 12;
    if (!standing) this.landedAt = undefined; else this.landedAt ??= now;
    if (this.state === 'idle' && this.landedAt !== undefined && now - this.landedAt > 400) this.request();
    let nearest: Keepsake | undefined;
    let best = 50;
    for (const key of Object.keys(gardenObjects) as Keepsake[]) {
      const distance = Math.hypot(position.x - gardenObjects[key].x, position.z - gardenObjects[key].z);
      if (distance < best) { best = distance; nearest = key; }
    }
    if (nearest !== this.current) this.show(nearest);
  }

  public dispose(): void { this.panel.remove(); }

  private request(): void { this.state = this.presence.openGarden() ? 'waiting' : 'offline'; }

  private receive(event: GardenEvent): void {
    if (event.kind === 'open') { this.state = 'open'; this.content = event.content; this.guestbook = event.guestbook; }
    else if (event.kind === 'closed') {
      // 位置消息可能还在路上，隔一秒再问两次。
      if (this.retries < 2) { this.retries += 1; window.setTimeout(() => { if (this.state === 'waiting') this.request(); }, 1000); return; }
      this.state = 'closed';
    }
    else this.guestbook = [...this.guestbook, event.entry].slice(-gardenLimits.guestbookEntries);
    this.show(this.current, true);
  }

  private show(keepsake: Keepsake | undefined, refresh = false): void {
    if (keepsake === this.current && !refresh) return;
    const typing = this.panel.querySelector('textarea')?.value ?? '';
    this.current = keepsake;
    this.panel.hidden = !keepsake;
    this.panel.replaceChildren();
    if (!keepsake) return;
    const heading = document.createElement('h2'); heading.textContent = titles[keepsake];
    this.panel.append(heading);
    const note = (text: string): void => { const paragraph = document.createElement('p'); paragraph.className = 'garden-note'; paragraph.textContent = text; this.panel.append(paragraph); };
    if (this.state === 'closed') { note('这里的东西，只给一路走进来的人看。'); return; }
    if (this.state === 'offline') { note('现在连不上，过一会儿再来看。'); return; }
    if (this.state !== 'open') { note('……'); return; }
    if (keepsake === 'letter') {
      if (!this.content.letter.trim()) { note('这封信还没写。'); return; }
      for (const block of this.content.letter.split(/\n\s*\n/)) {
        const paragraph = document.createElement('p'); paragraph.textContent = block.trim(); this.panel.append(paragraph);
      }
      return;
    }
    if (keepsake === 'memories') {
      if (!this.content.memories.length) { note('这里还空着。'); return; }
      for (const memory of this.content.memories) {
        const article = document.createElement('article'); article.className = 'garden-memory';
        const title = document.createElement('h3'); title.textContent = memory.title;
        article.append(title);
        if (memory.image) { const image = document.createElement('img'); image.src = memory.image; image.alt = memory.title; image.loading = 'lazy'; article.append(image); }
        const text = document.createElement('p'); text.textContent = memory.text; article.append(text);
        this.panel.append(article);
      }
      return;
    }
    // 留言本：最新的在最上面；每个人隔一会儿才能再写一句。
    const form = document.createElement('form'); form.className = 'garden-form';
    const field = document.createElement('textarea'); field.maxLength = gardenLimits.guestbookText; field.rows = 2;
    field.placeholder = '给下一个走到这里的人留一句话'; field.value = typing;
    const button = document.createElement('button'); button.type = 'submit'; button.textContent = '留下';
    const waiting = performance.now() - this.lastWrite < gardenLimits.guestbookInterval;
    button.disabled = waiting;
    form.append(field, button);
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      if (!field.value.trim() || performance.now() - this.lastWrite < gardenLimits.guestbookInterval) return;
      this.presence.writeGuestbook(field.value);
      this.lastWrite = performance.now();
      field.value = ''; button.disabled = true;
      window.setTimeout(() => { button.disabled = false; }, gardenLimits.guestbookInterval);
    });
    this.panel.append(form);
    if (!this.guestbook.length) note('还没有人留过话。');
    for (const entry of [...this.guestbook].reverse()) {
      const item = document.createElement('p'); item.className = 'garden-entry';
      const date = document.createElement('time'); date.dateTime = new Date(entry.at).toISOString();
      date.textContent = new Date(entry.at).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' });
      item.append(date, document.createTextNode(entry.text));
      this.panel.append(item);
    }
  }
}
