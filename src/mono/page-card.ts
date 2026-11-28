import * as THREE from 'three';
import type { Segment } from './blocks';
import type { VisualBuilder } from './objects';
import type { PageRoom } from '../world';
import { cardHeight, cardWidth } from '../world';
import { entriesFor, type CollectionKind } from '../content';

// 门后页面房间里的卡片：像投影仪一样，从地面离门最远的那条边往上投出来，底边贴着那条边，和门平行、朝着门。
// 视线照进这个房间时画面往上展开，离开以后收回去。两面印着同样的画面，四周一圈白线。
// 画面是站长网站上每个地方的印象：Notes 和 Essays 写着页面名和文章标题；项目卡片是照着项目画的一张图，项目名在图里。
const width = 1024, height = 768;
// 字体列表：extra 放在最前面；为空时不留多余的逗号，否则整条 font 设置会失效。
const family = (extra: string): string =>
  [extra, "-apple-system, 'Helvetica Neue', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans SC', sans-serif"].filter(Boolean).join(', ');

export class PageCard {
  public readonly group = new THREE.Group();
  private readonly material: THREE.ShaderMaterial;
  private readonly texture: THREE.CanvasTexture;
  private progress = 0;
  private target = 0;

  public constructor(builder: VisualBuilder, public readonly room: PageRoom) {
    this.texture = new THREE.CanvasTexture(drawCard(room.door.id));
    this.texture.anisotropy = 4;
    this.material = builder.rendering.createCardMaterial(this.texture);
    this.group.name = 'PageCard';
    this.group.position.copy(room.card);
    // 本地 +z 指向门，本地 y 从地面往上。
    const toward = room.forward.clone().negate();
    this.group.rotation.y = Math.atan2(toward.x, toward.z);
    const geometry = new THREE.PlaneGeometry(cardWidth, cardHeight).translate(0, cardHeight / 2, 0);
    const front = new THREE.Mesh(geometry, this.material);
    // 背面是同一张画面转过来，从另一侧看字也是正的。
    const back = new THREE.Mesh(geometry, this.material);
    back.rotation.y = Math.PI;
    const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([x, y]) => new THREE.Vector3(x * cardWidth / 2, y * cardHeight, 0));
    const frame = builder.createStroke(corners.map((corner, index): Segment => [corner, corners[(index + 1) % 4]]));
    this.group.add(front, back, frame);
    this.group.scale.y = 0.001;
    this.group.visible = false;
  }

  public get animating(): boolean { return this.progress !== this.target; }

  // lit：视线照进这个房间（球在房间里，或者透过开着的门看到它）。
  public update(lit: boolean, delta: number): void {
    this.target = lit ? 1 : 0;
    this.progress = this.target > this.progress ? Math.min(this.target, this.progress + delta / 0.5) : Math.max(this.target, this.progress - delta / 0.35);
    const eased = THREE.MathUtils.smootherstep(this.progress, 0, 1);
    this.group.visible = this.progress > 0;
    this.group.scale.y = Math.max(0.001, eased);
  }

  public dispose(): void { this.texture.dispose(); }
}

function canvas(): { element: HTMLCanvasElement; context: CanvasRenderingContext2D } {
  const element = document.createElement('canvas');
  element.width = width; element.height = height;
  const context = element.getContext('2d');
  if (!context) throw new Error('Page cards require Canvas 2D');
  return { element, context };
}

const spaced = (context: CanvasRenderingContext2D, amount: number): void => {
  if ('letterSpacing' in context) (context as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${amount}px`;
};

// 字太长时缩小字号，让它放得下。
function fitText(context: CanvasRenderingContext2D, text: string, size: number, weight: string, face: string, limit: number): void {
  let current = size;
  do { context.font = `${weight} ${current}px ${face}`; current -= 2; } while (context.measureText(text).width > limit && current > 12);
}

function drawCard(id: string): HTMLCanvasElement {
  if (id === 'notes' || id === 'essays') return collection(id);
  if (id === 'chuan-zi') return chuanZi();
  if (id === 'hockey') return hockey();
  if (id === 'old-bilibili') return oldBilibili();
  throw new Error(`No card for ${id}`);
}

// Notes 和 Essays：黑底白字，和真正的页面同一种样子，字放大到在走廊里也看得清。最多列三篇。
function collection(kind: CollectionKind): HTMLCanvasElement {
  const { element, context } = canvas();
  context.fillStyle = '#000'; context.fillRect(0, 0, width, height);
  const face = family('');
  context.strokeStyle = '#fff'; context.lineWidth = 7;
  context.beginPath(); context.arc(140, 176, 34, 0, Math.PI * 2); context.stroke();
  context.fillStyle = '#fff'; context.font = `400 112px ${face}`; spaced(context, 12);
  context.fillText(kind.toUpperCase(), 210, 216);
  const rule = (y: number): void => { context.fillStyle = 'rgba(255,255,255,0.6)'; context.fillRect(110, y, 804, 3); };
  rule(282);
  entriesFor(kind).slice(0, 3).forEach((entry, index) => {
    const top = 282 + index * 152, baseline = top + 100;
    context.fillStyle = 'rgba(255,255,255,0.55)'; context.font = `400 34px ${face}`; spaced(context, 0);
    context.fillText(String(index + 1).padStart(2, '0'), 124, baseline - 6);
    context.fillStyle = '#fff'; spaced(context, 6);
    fitText(context, entry.title, 78, '400', face, 680);
    context.fillText(entry.title, 210, baseline);
    context.fillRect(210, baseline + 16, context.measureText(entry.title).width, 4);
    rule(top + 152);
  });
  return element;
}

// 击鼓传字：米白的底，两位玩家中间一面鼓，黄线从当前作答的人连到鼓上，下面是要接的字；名字用宋体写在最上面。
function chuanZi(): HTMLCanvasElement {
  const { element, context } = canvas();
  context.fillStyle = '#f7f5f0'; context.fillRect(0, 0, width, height);
  context.fillStyle = '#1d1d1b'; context.font = `600 132px 'Songti SC', 'STSong', 'Noto Serif SC', 'SimSun', serif`; spaced(context, 18);
  context.textAlign = 'center'; context.fillText('击鼓传字', width / 2, 200); context.textAlign = 'left';
  const drumRed = '#97372a';
  // 左边的玩家和黄线。
  context.strokeStyle = '#f2b233'; context.lineWidth = 14; context.lineCap = 'round';
  context.beginPath(); context.moveTo(250, 400); context.lineTo(440, 400); context.stroke();
  context.fillStyle = '#4c6d86'; context.beginPath(); context.arc(220, 400, 58, 0, Math.PI * 2); context.fill();
  context.strokeStyle = '#fff'; context.lineWidth = 9;
  context.beginPath(); context.arc(220, 384, 16, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.arc(220, 432, 28, Math.PI * 1.1, Math.PI * 1.9); context.stroke();
  // 右边的电脑玩家。
  context.strokeStyle = drumRed; context.lineWidth = 7;
  context.beginPath(); context.arc(810, 400, 58, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.roundRect(784, 382, 52, 38, 8); context.stroke();
  context.beginPath(); context.moveTo(810, 382); context.lineTo(810, 368); context.stroke();
  context.fillStyle = drumRed; context.fillRect(796, 396, 7, 7); context.fillRect(817, 396, 7, 7);
  // 中间的鼓：鼓面、鼓身的竖线和两根交叉的鼓槌。
  context.strokeStyle = drumRed; context.lineWidth = 9; context.lineJoin = 'round';
  context.beginPath(); context.ellipse(515, 372, 78, 24, 0, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.moveTo(437, 372); context.lineTo(437, 430); context.ellipse(515, 430, 78, 24, 0, Math.PI, 0, true); context.lineTo(593, 372); context.stroke();
  for (const x of [470, 515, 560]) { context.beginPath(); context.moveTo(x, 394); context.lineTo(x, 452); context.stroke(); }
  context.beginPath(); context.moveTo(470, 320); context.lineTo(540, 372); context.moveTo(560, 320); context.lineTo(490, 372); context.stroke();
  // 下面是一个要接的字和两格空位。
  context.font = `500 64px 'Songti SC', 'STSong', 'Noto Serif SC', serif`; context.textAlign = 'center';
  [['天', 380], ['', 512], ['', 644]].forEach(([text, x], index) => {
    context.strokeStyle = '#3a3a37'; context.lineWidth = 4; context.setLineDash(index ? [10, 8] : []);
    context.strokeRect(Number(x) - 50, 540, 100, 100);
    context.fillStyle = '#1d1d1b'; context.fillText(String(text), Number(x), 614);
  });
  context.setLineDash([]); context.textAlign = 'left';
  return element;
}

// Hockey：纸色的桌面，黑色的边墙被球撞得往外鼓了一下；中线、中圈、球门和两个大比分都淡淡的。
// HOCKEY 写在桌面上方，O 是一枚转着的冰球（圆圈加十字）。下面是一局进行中的样子：
// 左边是玩家的球拍（圆圈套小圆圈），右边是电脑的球拍（圆圈加实心点），冰球刚从下面的墙弹回来，留下一道淡淡的轨迹和 v = 86。
function hockey(): HTMLCanvasElement {
  const { element, context } = canvas();
  const ink = (alpha: number): string => `rgba(34,34,32,${alpha})`;
  const sans = `'Helvetica Neue', Arial, ${family('')}`;
  context.fillStyle = '#eceae4'; context.fillRect(0, 0, width, height);
  const left = 64, right = 960, top = 84, bottom = 700, middle = (top + bottom) / 2;
  // 淡淡的比分、中线、中圈和两边的球门。
  context.fillStyle = ink(0.07); context.font = `700 330px ${sans}`; context.textAlign = 'center'; context.textBaseline = 'middle';
  context.fillText('2', 290, middle + 50); context.fillText('1', 734, middle + 50);
  context.textBaseline = 'alphabetic';
  context.strokeStyle = ink(0.12); context.lineWidth = 6;
  context.beginPath(); context.moveTo(width / 2, top); context.lineTo(width / 2, bottom); context.stroke();
  context.beginPath(); context.arc(width / 2, middle + 50, 84, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.arc(left, middle + 50, 118, -Math.PI / 2, Math.PI / 2); context.stroke();
  context.beginPath(); context.arc(right, middle + 50, 118, Math.PI / 2, Math.PI * 1.5); context.stroke();
  context.strokeStyle = ink(0.2);
  context.strokeRect(left - 26, middle - 50, 26, 200); context.strokeRect(right, middle - 50, 26, 200);
  // 黑色的边墙，下面那段在冰球撞到的地方往外鼓。
  context.strokeStyle = ink(1); context.lineWidth = 10; context.lineJoin = 'round';
  context.beginPath();
  context.moveTo(left, top); context.lineTo(right, top); context.lineTo(right, bottom);
  context.quadraticCurveTo(470, bottom + 26, left, bottom); context.closePath(); context.stroke();
  // HOCKEY：H、冰球 O、CKEY，字间距和 Hockey 的标题一样是 0.06em。
  const size = 150, baseline = 262, puck = size * 0.8;
  context.font = `900 ${size}px ${sans}`; spaced(context, size * 0.06); context.textAlign = 'left'; context.fillStyle = ink(1);
  const head = context.measureText('H').width, tail = context.measureText('CKEY').width;
  const start = (width - (head + size * 0.01 + puck + size * 0.07 + tail)) / 2;
  context.fillText('H', start, baseline);
  const puckX = start + head + size * 0.01 + puck / 2, puckY = baseline - size * 0.36;
  const drawPuck = (x: number, y: number, radius: number, angle: number, line: number): void => {
    context.save(); context.translate(x, y); context.rotate(angle);
    context.strokeStyle = ink(1); context.lineWidth = line; context.lineCap = 'round';
    context.beginPath(); context.arc(0, 0, radius - line / 2, 0, Math.PI * 2); context.stroke();
    const arm = radius * 0.625;
    context.beginPath(); context.moveTo(0, -arm); context.lineTo(0, arm); context.moveTo(-arm, 0); context.lineTo(arm, 0); context.stroke();
    context.restore();
  };
  drawPuck(puckX, puckY, puck / 2, 0.6, puck * 5 / 48);
  context.fillText('CKEY', puckX + puck / 2 + size * 0.07, baseline);
  spaced(context, 0);
  // 冰球的轨迹：从玩家的球拍出发，撞到下面的墙弹回来。
  const puckAt: [number, number] = [640, 556];
  context.strokeStyle = ink(0.16); context.lineWidth = 4;
  context.beginPath(); context.moveTo(250, 470); context.lineTo(470, 706); context.lineTo(...puckAt); context.stroke();
  // 两只球拍。
  context.lineWidth = 9; context.strokeStyle = ink(1);
  context.beginPath(); context.arc(228, 452, 46, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.arc(228, 452, 16, 0, Math.PI * 2); context.stroke();
  context.beginPath(); context.arc(828, 430, 46, 0, Math.PI * 2); context.stroke();
  context.fillStyle = ink(1); context.beginPath(); context.arc(828, 430, 15, 0, Math.PI * 2); context.fill();
  drawPuck(...puckAt, 30, 0.25, 7);
  // v = 86：斜体的 v 和正体的数字，用 Hockey 里的衬线字。
  context.fillStyle = ink(0.5);
  context.font = `italic 700 50px 'Times New Roman', serif`; context.textAlign = 'right'; context.fillText('v', 694, 650);
  context.font = `700 50px 'Times New Roman', serif`; context.textAlign = 'left'; context.fillText('= 86', 702, 650);
  return element;
}

// old bilibili：橙黄的页头飘着几片叶子，蓝色圆体的 bilibili 加粉色的 old 气泡，下面一条蓝色导航，几格视频，角上一台老电视。
function oldBilibili(): HTMLCanvasElement {
  const { element, context } = canvas();
  context.fillStyle = '#ffffff'; context.fillRect(0, 0, width, height);
  const header = context.createLinearGradient(0, 0, 0, 380);
  header.addColorStop(0, '#ffc98a'); header.addColorStop(1, '#fff3e2');
  context.fillStyle = header; context.fillRect(0, 0, width, 380);
  context.fillStyle = '#f08a2c';
  for (const [x, y, r] of [[90, 80, 9], [240, 300, 7], [700, 70, 8], [920, 250, 10], [610, 330, 6], [860, 120, 6]]) {
    context.beginPath(); context.ellipse(x, y, r * 1.5, r, 0.6, 0, Math.PI * 2); context.fill();
  }
  // bilibili：蓝色圆体，白边，外面一圈深蓝。
  const logo = `800 200px 'Arial Rounded MT Bold', 'Nunito', 'Varela Round', ${family('')}`;
  context.font = logo; context.textAlign = 'center'; context.lineJoin = 'round';
  context.lineWidth = 34; context.strokeStyle = '#1b6fa8'; context.strokeText('bilibili', 540, 270);
  context.lineWidth = 20; context.strokeStyle = '#ffffff'; context.strokeText('bilibili', 540, 270);
  const blue = context.createLinearGradient(0, 130, 0, 280);
  blue.addColorStop(0, '#6cd0ff'); blue.addColorStop(1, '#1d9be0');
  context.fillStyle = blue; context.fillText('bilibili', 540, 270);
  // 粉色的 old 气泡斜贴在左上角。
  context.save(); context.translate(210, 128); context.rotate(-0.18);
  context.fillStyle = '#ff5f9e'; context.strokeStyle = '#ffffff'; context.lineWidth = 10;
  context.beginPath(); context.ellipse(0, 0, 104, 62, 0, 0, Math.PI * 2); context.fill(); context.stroke();
  context.fillStyle = '#ffffff'; context.font = `800 84px 'Arial Rounded MT Bold', 'Nunito', ${family('')}`;
  context.fillText('old', 0, 28); context.restore();
  // 蓝色导航和几格视频。
  const nav = context.createLinearGradient(0, 400, 0, 460);
  nav.addColorStop(0, '#4cb7ec'); nav.addColorStop(1, '#1c86c7');
  context.fillStyle = nav; context.fillRect(0, 400, width, 60);
  context.fillStyle = '#ffffff'; context.font = `600 30px ${family('')}`; context.textAlign = 'left';
  ['首页', '动画', '音乐', '游戏', '鬼畜', '科技'].forEach((item, index) => context.fillText(item, 70 + index * 120, 441));
  const thumbs = ['#f5c26b', '#8fc7e8', '#e88f8f', '#9ed39a'];
  thumbs.forEach((color, index) => {
    const x = 60 + index * 200, y = 500;
    context.fillStyle = color; context.fillRect(x, y, 172, 118);
    context.fillStyle = 'rgba(255,255,255,0.9)';
    context.beginPath(); context.moveTo(x + 72, y + 38); context.lineTo(x + 72, y + 80); context.lineTo(x + 108, y + 59); context.fill();
    context.fillStyle = '#c7c7c7'; context.fillRect(x, y + 132, 150, 14); context.fillRect(x, y + 156, 96, 12);
  });
  // 角上的老电视：木色外壳、彩条屏幕和两根天线。
  context.fillStyle = '#8a5a2b'; context.beginPath(); context.roundRect(860, 510, 120, 100, 14); context.fill();
  ['#ff4d4d', '#ffd93b', '#4cd964', '#4fc3ff', '#b36bff'].forEach((color, index) => { context.fillStyle = color; context.fillRect(874 + index * 15, 526, 15, 64); });
  context.strokeStyle = '#5a3a1c'; context.lineWidth = 6;
  context.beginPath(); context.moveTo(900, 510); context.lineTo(880, 476); context.moveTo(940, 510); context.lineTo(962, 478); context.stroke();
  return element;
}
