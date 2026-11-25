import * as THREE from 'three';
import { SVGLoader } from 'three/addons/loaders/SVGLoader.js';
import type { Segment } from './blocks';
import reliefSingleLine from './assets/relief-single-line.svg?raw';

// 门名使用单线字体 Relief SingleLine，和门内图形一样由屏幕空间线条画出。
export const doorTitleCapHeight = 14;
export const doorTitleBaseline = 84;

interface Glyph { name: string; advance: number; path: string }
interface KerningPair { first: Set<string>; second: Set<string>; amount: number }
interface SingleLineFont { capHeight: number; glyphs: Map<string, Glyph>; kerning: KerningPair[] }

let font: SingleLineFont | undefined;

function singleLineFont(): SingleLineFont {
  if (font) return font;
  const source = new DOMParser().parseFromString(reliefSingleLine, 'image/svg+xml');
  const fontElement = source.querySelector('font');
  const face = source.querySelector('font-face');
  if (!fontElement || !face) throw new Error('Door title font lacks its font description');
  const defaultAdvance = Number(fontElement.getAttribute('horiz-adv-x'));
  const glyphs = new Map<string, Glyph>();
  for (const glyph of source.querySelectorAll('glyph')) {
    const unicode = glyph.getAttribute('unicode');
    if (!unicode || Array.from(unicode).length !== 1) continue;
    glyphs.set(unicode, {
      name: glyph.getAttribute('glyph-name') ?? unicode,
      advance: Number(glyph.getAttribute('horiz-adv-x') ?? defaultAdvance),
      path: glyph.getAttribute('d') ?? '',
    });
  }
  const names = (value: string | null): Set<string> => new Set(value?.split(',') ?? []);
  const kerning = [...source.querySelectorAll('hkern')].map((pair) => ({
    first: names(pair.getAttribute('g1')), second: names(pair.getAttribute('g2')), amount: Number(pair.getAttribute('k')),
  }));
  font = { capHeight: Number(face.getAttribute('cap-height')), glyphs, kerning };
  return font;
}

// 返回以基线为 y = 0、水平居中的线段，大写字母高度为 doorTitleCapHeight 世界单位。
export function doorTitleSegments(text: string): Segment[] {
  const { capHeight, glyphs, kerning } = singleLineFont();
  const characters = Array.from(text).map((character) => {
    const glyph = glyphs.get(character);
    if (!glyph) throw new Error(`Door title font lacks "${character}"`);
    return glyph;
  });
  let x = 0;
  const paths = characters.map((glyph, index) => {
    const path = glyph.path ? `<path d="${glyph.path}" transform="translate(${x} 0)"/>` : '';
    const next = characters[index + 1];
    const pair = next && kerning.find(({ first, second }) => first.has(glyph.name) && second.has(next.name));
    x += glyph.advance - (pair ? pair.amount : 0);
    return path;
  });
  const lines = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg">${paths.join('')}</svg>`).paths
    .flatMap((path) => path.subPaths.map((subPath) => subPath.getPoints(12)));
  const bounds = new THREE.Box2().setFromPoints(lines.flat());
  if (bounds.isEmpty()) throw new Error('Door title requires visible letters');
  const center = (bounds.min.x + bounds.max.x) / 2;
  const scale = doorTitleCapHeight / capHeight;
  // 字体坐标的 y 轴朝上，与门所在平面一致。
  const place = (point: THREE.Vector2): THREE.Vector3 => new THREE.Vector3((point.x - center) * scale, point.y * scale, 0);
  const segments: Segment[] = [];
  for (const line of lines) {
    for (let index = 1; index < line.length; index += 1) {
      const segment: Segment = [place(line[index - 1]), place(line[index])];
      if (segment[0].distanceToSquared(segment[1]) < 1e-12) continue;
      segments.push(segment);
    }
  }
  return segments;
}
