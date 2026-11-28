import * as THREE from 'three';

// 花园材质的细纹理：每种材料一张颜色图和一张凹凸图，用画布按固定的随机种子画出来，每次打开都一样。
// 颜色图接近中性的浅色，材料的颜色由材质本身给；凹凸图由一张灰度高度图换算成法线图，亮处高、暗处低，四边首尾相接可以平铺。
export interface Surface { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture }

function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function paint(width: number, height: number, draw: (context: CanvasRenderingContext2D) => void): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Garden textures require Canvas 2D');
  draw(context);
  return canvas;
}

// 在 (x, y) 处画一样东西，同时在四边对面各画一次，平铺时接缝处看不出断开。
function wrapped(width: number, height: number, draw: (x: number, y: number) => void, x: number, y: number): void {
  for (const dx of [-width, 0, width]) for (const dy of [-height, 0, height]) draw(x + dx, y + dy);
}

function normalFrom(source: HTMLCanvasElement, strength: number): THREE.CanvasTexture {
  const { width, height } = source;
  const pixels = source.getContext('2d')!.getImageData(0, 0, width, height).data;
  const sample = (x: number, y: number): number => pixels[(((y + height) % height) * width + ((x + width) % width)) * 4] / 255;
  const out = document.createElement('canvas');
  out.width = width; out.height = height;
  const context = out.getContext('2d')!;
  const image = context.createImageData(width, height);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    // 画布的 y 朝下，贴图的 v 朝上，所以竖直方向的斜率取反。
    const dx = (sample(x + 1, y) - sample(x - 1, y)) * strength, dy = (sample(x, y + 1) - sample(x, y - 1)) * strength;
    const length = Math.hypot(dx, dy, 1);
    const index = (y * width + x) * 4;
    image.data[index] = (-dx / length * 0.5 + 0.5) * 255;
    image.data[index + 1] = (dy / length * 0.5 + 0.5) * 255;
    image.data[index + 2] = (1 / length * 0.5 + 0.5) * 255;
    image.data[index + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(out);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

function surface(color: HTMLCanvasElement, height: HTMLCanvasElement, strength: number): Surface {
  const map = new THREE.CanvasTexture(color);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = 8;
  return { map, normalMap: normalFrom(height, strength) };
}

// 灰泥：一片片深浅不同的抹痕，细小的砂粒和偶尔一道细裂缝。
export function plaster(): Surface {
  const size = 256, random = seeded(21);
  const blots: [number, number, number, number][] = Array.from({ length: 70 }, () => [random() * size, random() * size, 10 + random() * 40, random()]);
  const strokes: [number, number, number, number][] = Array.from({ length: 40 }, () => [random() * size, random() * size, 14 + random() * 30, random() * Math.PI]);
  const grains: [number, number, number][] = Array.from({ length: 900 }, () => [random() * size, random() * size, random()]);
  const color = paint(size, size, (context) => {
    context.fillStyle = '#f6efe4'; context.fillRect(0, 0, size, size);
    for (const [x, y, r, tone] of blots) wrapped(size, size, (px, py) => {
      const gradient = context.createRadialGradient(px, py, 0, px, py, r);
      gradient.addColorStop(0, tone < 0.5 ? 'rgba(150,120,90,0.07)' : 'rgba(255,255,255,0.12)'); gradient.addColorStop(1, 'rgba(0,0,0,0)');
      context.fillStyle = gradient; context.fillRect(px - r, py - r, r * 2, r * 2);
    }, x, y);
    for (const [x, y, tone] of grains) { context.fillStyle = tone < 0.6 ? 'rgba(120,95,70,0.18)' : 'rgba(255,255,255,0.4)'; context.fillRect(x, y, 1, 1); }
  });
  const height = paint(size, size, (context) => {
    context.fillStyle = '#808080'; context.fillRect(0, 0, size, size);
    for (const [x, y, r, angle] of strokes) wrapped(size, size, (px, py) => {
      context.strokeStyle = 'rgba(255,255,255,0.18)'; context.lineWidth = 5;
      context.beginPath(); context.arc(px, py, r, angle, angle + 1.4); context.stroke();
    }, x, y);
    for (const [x, y, tone] of grains) { context.fillStyle = tone < 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.35)'; context.fillRect(x, y, 1, 1); }
    context.strokeStyle = 'rgba(0,0,0,0.6)'; context.lineWidth = 1;
    context.beginPath(); context.moveTo(40, 30); context.lineTo(52, 58); context.lineTo(47, 80); context.lineTo(60, 104); context.stroke();
  });
  return surface(color, height, 2.2);
}

// 木头：顺着长边的木纹，几处节疤，每隔一段一条板缝。
export function wood(): Surface {
  const size = 256, random = seeded(33);
  const lines = Array.from({ length: 60 }, () => ({ y: random() * size, phase: random() * 6, amplitude: 1 + random() * 3, tone: random() }));
  const knots: [number, number][] = Array.from({ length: 3 }, () => [random() * size, random() * size]);
  const draw = (context: CanvasRenderingContext2D, light: string, dark: string, seam: string): void => {
    context.fillStyle = light; context.fillRect(0, 0, size, size);
    for (const { y, phase, amplitude, tone } of lines) {
      context.strokeStyle = tone < 0.5 ? dark : 'rgba(255,255,255,0.12)'; context.lineWidth = 1 + tone * 1.5;
      context.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const offset = y + Math.sin(x / size * Math.PI * 2 + phase) * amplitude;
        if (x === 0) context.moveTo(x, offset); else context.lineTo(x, offset);
      }
      context.stroke();
    }
    for (const [x, y] of knots) {
      context.strokeStyle = dark; context.lineWidth = 1.5;
      for (const r of [3, 6, 9]) { context.beginPath(); context.ellipse(x, y, r * 2.2, r, 0, 0, Math.PI * 2); context.stroke(); }
    }
    context.fillStyle = seam;
    for (const x of [0, 128]) context.fillRect(x, 0, 2, size);
  };
  const color = paint(size, size, (context) => draw(context, '#f1e3cf', 'rgba(110,70,35,0.22)', 'rgba(70,40,20,0.45)'));
  const height = paint(size, size, (context) => draw(context, '#8a8a8a', 'rgba(0,0,0,0.35)', 'rgba(0,0,0,0.9)'));
  return surface(color, height, 2.6);
}

// 石头：灰色里夹着深浅不一的斑点和小坑。
export function stone(): Surface {
  const size = 128, random = seeded(45);
  const specks: [number, number, number, number][] = Array.from({ length: 500 }, () => [random() * size, random() * size, 0.5 + random() * 2, random()]);
  const color = paint(size, size, (context) => {
    context.fillStyle = '#e6e1d8'; context.fillRect(0, 0, size, size);
    for (const [x, y, r, tone] of specks) {
      context.fillStyle = tone < 0.5 ? 'rgba(90,85,80,0.25)' : 'rgba(255,255,255,0.35)';
      context.beginPath(); context.arc(x, y, r, 0, Math.PI * 2); context.fill();
    }
  });
  const height = paint(size, size, (context) => {
    context.fillStyle = '#808080'; context.fillRect(0, 0, size, size);
    for (const [x, y, r, tone] of specks) {
      context.fillStyle = tone < 0.5 ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.4)';
      context.beginPath(); context.arc(x, y, r, 0, Math.PI * 2); context.fill();
    }
  });
  return surface(color, height, 3);
}

// 土层：几条波浪形的分层，夹着浅色的小石子、深色的细根和裂缝。
export function soil(): Surface {
  const width = 512, height = 256, random = seeded(57);
  const bands = Array.from({ length: 5 }, (_, band) => Array.from({ length: 33 }, (_, index) => 40 + band * 46 + Math.sin(index * 0.7 + band) * 5 + random() * 4));
  const pebbles: [number, number, number, number, number][] = Array.from({ length: 140 }, () => [random() * width, random() * height, 2 + random() * 6, 1.5 + random() * 3.5, random() * Math.PI]);
  const roots = Array.from({ length: 10 }, () => { const x = random() * width, y = random() * height; return [[x, y], [x + (random() - 0.5) * 30, y + 10 + random() * 14], [x + (random() - 0.5) * 50, y + 26 + random() * 20]]; });
  const draw = (context: CanvasRenderingContext2D, base: string, layer: (band: number) => string, light: string, dark: string): void => {
    context.fillStyle = base; context.fillRect(0, 0, width, height);
    bands.forEach((points, band) => {
      context.fillStyle = layer(band);
      context.beginPath(); context.moveTo(0, height);
      points.forEach((y, index) => context.lineTo(index * 16, y));
      context.lineTo(width, height); context.fill();
    });
    for (const [x, y, rx, ry, angle] of pebbles) {
      context.fillStyle = light; context.beginPath(); context.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2); context.fill();
    }
    context.strokeStyle = dark; context.lineWidth = 1.5;
    for (const points of roots) {
      context.beginPath(); points.forEach(([x, y], index) => (index ? context.lineTo(x, y) : context.moveTo(x, y))); context.stroke();
    }
  };
  const color = paint(width, height, (context) => draw(context, '#f2ece4', (band) => `rgba(70,45,25,${0.05 + band * 0.03})`, 'rgba(255,250,240,0.55)', 'rgba(50,30,15,0.4)'));
  const relief = paint(width, height, (context) => draw(context, '#808080', (band) => `rgba(0,0,0,${0.03 + band * 0.02})`, 'rgba(255,255,255,0.6)', 'rgba(0,0,0,0.6)'));
  return surface(color, relief, 2.4);
}

// 草地的凹凸：一根根往上的短草叶。只给法线，颜色仍用地面那张画好小路的图。
export function grassRelief(): THREE.CanvasTexture {
  const size = 256, random = seeded(69);
  const relief = paint(size, size, (context) => {
    context.fillStyle = '#808080'; context.fillRect(0, 0, size, size);
    context.lineCap = 'round';
    for (let index = 0; index < 1600; index += 1) {
      const x = random() * size, y = random() * size, length = 3 + random() * 6, lean = (random() - 0.5) * 3;
      wrapped(size, size, (px, py) => {
        context.strokeStyle = `rgba(255,255,255,${0.25 + random() * 0.3})`; context.lineWidth = 1.2;
        context.beginPath(); context.moveTo(px, py); context.lineTo(px + lean, py - length); context.stroke();
      }, x, y);
    }
  });
  return normalFrom(relief, 3);
}
