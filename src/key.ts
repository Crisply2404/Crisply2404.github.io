// 钥匙：在网页形态里捡到，记在这台设备的浏览器里，游戏形态的钥匙门据此打开。
const storageKey = 'crisply2404-key';
export const hasKey = (): boolean => localStorage.getItem(storageKey) === '1';
export const takeKey = (): void => localStorage.setItem(storageKey, '1');

export const keyIcon = `<svg class="key-icon" viewBox="0 0 30 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="5"/><path d="M12 7h16M22 7v4M26 7v3"/></svg>`;

// 藏在网页形态站点名称后面的钥匙：名称的文字被小球撞开多少，钥匙就显出多少；完全显出以后小球碰到它就捡起来。
export class HiddenKey {
  private readonly element = document.createElement('span');
  private taken = false;

  public constructor(private readonly title: HTMLElement) {
    this.element.className = 'hidden-key';
    this.element.innerHTML = keyIcon;
    title.after(this.element);
  }

  public update(displacement: number, ball: { x: number; y: number }): void {
    if (this.taken) return;
    const bounds = this.title.getBoundingClientRect();
    const x = bounds.left + bounds.width / 2, y = bounds.top + bounds.height / 2;
    const shown = Math.min(1, displacement / 14);
    Object.assign(this.element.style, { left: `${x - 13}px`, top: `${y - 6}px`, opacity: String(shown) });
    if (shown >= 1 && Math.hypot(ball.x - x, ball.y - y) < 18) {
      this.taken = true;
      takeKey();
      this.destroy();
      showKeyInHeader();
    }
  }

  public destroy(): void { this.element.remove(); }
}

// 捡到钥匙以后，顶部栏站点名称旁边一直显示一把小钥匙。
export function showKeyInHeader(): void {
  const title = document.querySelector<HTMLElement>('.site-header .site-title');
  if (!title || !hasKey() || document.querySelector('.site-header .key-item')) return;
  const item = document.createElement('span');
  item.className = 'key-item';
  item.innerHTML = keyIcon;
  title.after(item);
}
