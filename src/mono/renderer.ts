import * as THREE from 'three';
import { CONFIG } from './config';
import coverage from './shaders/coverage.glsl?raw';
import distance from './shaders/distance.glsl?raw';
import strokeVertex from './shaders/stroke.vert.glsl?raw';
import strokeFragment from './shaders/stroke.frag.glsl?raw';
import playerVertex from './shaders/player.vert.glsl?raw';
import playerFragment from './shaders/player.frag.glsl?raw';
import flagVertex from './shaders/flag.vert.glsl?raw';
import flagFragment from './shaders/flag.frag.glsl?raw';
import panelVertex from './shaders/panel.vert.glsl?raw';
import panelFragment from './shaders/panel.frag.glsl?raw';

function include(source: string, functions: string): string {
  return source.replace('void main()', `${functions}\nvoid main()`);
}

// 视线裁剪：三个竖直平面围出一块楔形区域。mode 1 只画楔形以内，mode 2 只画楔形以外，mode 0 不裁剪。
// 线条按中心线上的点判断，方块和门板按表面上的点判断。
// 灯光：lantern 的 w 大于 0 时，只画离 lantern.xyz 不到 w 的东西。从 0.55w 往外按 4×4 的 Bayer 表一格格熄灭，
// 每格两个像素，到 w 处全黑。
const clipVertex = 'varying vec3 clip_world;\nvoid main() {\n  clip_world = (modelMatrix * vec4(position, 1.0)).xyz;';
const clipFragment = `uniform vec4 clip_planes[3];
uniform int clip_mode;
uniform vec4 lantern;
varying vec3 clip_world;
float lantern_bayer2(vec2 cell) {
  vec2 bit = mod(cell, 2.0);
  return 2.0 * abs(bit.x - bit.y) + bit.y;
}
float lantern_threshold(vec2 pixel) {
  vec2 cell = mod(floor(pixel / 2.0), 4.0);
  return (4.0 * lantern_bayer2(cell) + lantern_bayer2(floor(cell / 2.0)) + 0.5) / 16.0;
}
void main() {
  if (clip_mode != 0) {
    bool inside = true;
    for (int index = 0; index < 3; index += 1) {
      if (dot(clip_world, clip_planes[index].xyz) + clip_planes[index].w < 0.0) inside = false;
    }
    if ((clip_mode == 1) != inside) discard;
  }
  if (lantern.w > 0.0) {
    float dark = (distance(clip_world, lantern.xyz) / lantern.w - 0.55) / 0.45;
    if (dark >= 1.0 || dark > lantern_threshold(gl_FragCoord.xy)) discard;
  }`;

// 一次绘制里的一组物件：只显示 objects，按 mode 和 planes 裁剪；有 lantern 时只画灯光照到的地方。
export interface RenderPass { objects: readonly THREE.Object3D[]; mode: 0 | 1 | 2; planes?: readonly THREE.Plane[]; lantern?: THREE.Vector4 }

export class MonoRenderer {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly stroke: THREE.ShaderMaterial;
  public readonly playerFill: THREE.ShaderMaterial;
  public readonly playerOutline: THREE.ShaderMaterial;
  public readonly gatePanel: THREE.ShaderMaterial;
  public readonly sitePanel: THREE.ShaderMaterial;
  public readonly fineStroke: THREE.ShaderMaterial;
  public readonly black: THREE.ShaderMaterial;
  private readonly doorSymbols = new Map<number, THREE.ShaderMaterial>();
  private readonly clipPlanes = [new THREE.Vector4(), new THREE.Vector4(), new THREE.Vector4()];
  private readonly clipMode = { value: 0 };
  private readonly lantern = { value: new THREE.Vector4() };
  private readonly target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true });
  private readonly viewport = new THREE.Vector2(1, 1);
  private readonly inverseProjection = new THREE.Matrix4();
  private readonly projection = new THREE.Matrix4();
  private readonly materials = new Set<THREE.Material>();
  private readonly copyScene = new THREE.Scene();
  private readonly copyCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  public constructor(canvas: HTMLCanvasElement, transparent = false) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: transparent });
    // 三倍屏上按两倍画：线条看不出区别，要画的像素少一半以上。
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.target.texture.colorSpace = THREE.LinearSRGBColorSpace;
    this.stroke = this.shader(strokeVertex, include(strokeFragment, coverage));
    this.playerFill = this.shader(playerVertex, include(playerFragment, coverage));
    this.playerOutline = this.shader(playerVertex, include(playerFragment, coverage));
    this.playerOutline.defines = { PLAYER_OUTLINE: 1 };
    this.gatePanel = this.shader(panelVertex, include(panelFragment, distance), { panel_size: { value: new THREE.Vector2(58, 72) } });
    // 门板是一块不透明的黑色平面，和方块一样按深度遮挡：球在门后时被门板挡住的部分看不见，其余部分照常显示。
    this.sitePanel = this.shader(
      'void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }',
    );
    // 和门内图形一样 1.5 宽的线条，用来画视线引导的虚线。
    this.fineStroke = this.shader(strokeVertex, include(strokeFragment, coverage), { stroke_width: { value: 1.5 } });
    // 方块和尖刺的黑色表面，支持成批绘制的方块。
    this.black = this.shader(
      `varying vec3 clip_world;
      void main() {
        vec4 world = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          world = instanceMatrix * world;
        #endif
        world = modelMatrix * world;
        clip_world = world.xyz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
      'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }', {}, false);
    const copyMaterial = new THREE.ShaderMaterial({
      uniforms: { image: { value: this.target.texture }, surface_depth: { value: this.target.depthTexture } },
      defines: transparent ? { TRANSPARENT_BACKGROUND: 1 } : {},
      vertexShader: 'varying vec2 screen_uv; void main() { screen_uv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `uniform sampler2D image;
        uniform sampler2D surface_depth;
        varying vec2 screen_uv;
        void main() {
          float alpha = 1.0;
          #ifdef TRANSPARENT_BACKGROUND
            alpha = texture2D(surface_depth, screen_uv).r < 1.0 ? 1.0 : 0.0;
          #endif
          gl_FragColor = vec4(texture2D(image, screen_uv).rgb, alpha);
        }`,
      depthTest: false,
      depthWrite: false,
    });
    this.materials.add(copyMaterial);
    this.copyScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), copyMaterial));
  }

  // 门内图形的线条按场景深度遮挡，球在门前时挡住图形；同一线宽的图形共用一份材质。
  public doorSymbol(width: number): THREE.ShaderMaterial {
    let material = this.doorSymbols.get(width);
    if (!material) {
      material = this.shader(strokeVertex, include(strokeFragment, coverage), { stroke_width: { value: width } });
      this.doorSymbols.set(width, material);
    }
    return material;
  }

  // 门后投出来的页面卡片：贴图原样输出，不做颜色换算，参与视线裁剪。卡片不透明、写深度，
  // 后面的方块、线条和球都被它挡住，前面的照常画在它上面。只画正面。
  public createCardMaterial(map: THREE.Texture): THREE.ShaderMaterial {
    const material = this.shader(
      'varying vec2 card_uv;\nvoid main() {\n  card_uv = uv;\n  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);\n}',
      'uniform sampler2D map;\nvarying vec2 card_uv;\nvoid main() {\n  gl_FragColor = vec4(texture2D(map, card_uv).rgb, 1.0);\n}',
      { map: { value: map } });
    material.side = THREE.FrontSide;
    return material;
  }

  public createFlagMaterial(): THREE.ShaderMaterial {
    return this.shader(flagVertex, include(flagFragment, coverage + distance), { filled: { value: false } });
  }

  public resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
    this.renderer.getDrawingBufferSize(this.viewport);
    this.target.setSize(this.viewport.x, this.viewport.y);
  }

  // passes 为空时整个场景画一次；否则场景的直接子物件按每一组分别绘制，各用各的视线裁剪，共用同一份深度。
  public render(scene: THREE.Scene, camera: THREE.OrthographicCamera, passes?: readonly RenderPass[]): void {
    camera.updateMatrixWorld();
    scene.updateMatrixWorld(true);
    this.inverseProjection.copy(camera.projectionMatrixInverse);
    this.projection.copy(camera.projectionMatrix);
    const shown = new Map(scene.children.map((child) => [child, child.visible]));
    const draw = (): void => {
      if (!passes) { this.clipMode.value = 0; this.lantern.value.set(0, 0, 0, 0); this.renderer.render(scene, camera); return; }
      for (const pass of passes) {
        for (const [child, visible] of shown) child.visible = visible && pass.objects.includes(child);
        this.clipMode.value = pass.mode;
        pass.planes?.forEach((plane, index) => this.clipPlanes[index].set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant));
        if (pass.lantern) this.lantern.value.copy(pass.lantern); else this.lantern.value.set(0, 0, 0, 0);
        this.renderer.render(scene, camera);
      }
      for (const [child, visible] of shown) child.visible = visible;
      this.clipMode.value = 0;
      this.lantern.value.set(0, 0, 0, 0);
    };
    // 第 0 层是方块和球面，第 2 层是门板，一起写入颜色和深度；第 1 层的线条随后按这份深度绘制。
    camera.layers.set(0);
    camera.layers.enable(2);
    this.renderer.setRenderTarget(this.target);
    this.renderer.clear(true, true, true);
    draw();
    this.renderer.setRenderTarget(null);
    this.renderer.clear(true, true, true);
    this.renderer.render(this.copyScene, this.copyCamera);
    camera.layers.set(1);
    draw();
    camera.layers.enableAll();
  }

  public dispose(): void {
    for (const material of this.materials) material.dispose();
    this.copyScene.traverse((object) => { if (object instanceof THREE.Mesh) object.geometry.dispose(); });
    this.target.dispose();
    this.renderer.dispose();
  }

  private shader(vertexShader: string, fragmentShader: string, extra: Record<string, THREE.IUniform> = {}, clipFromPosition = true): THREE.ShaderMaterial {
    const material = new THREE.ShaderMaterial({
      vertexShader: clipFromPosition ? vertexShader.replace('void main() {', clipVertex) : vertexShader,
      fragmentShader: fragmentShader.replace('void main() {', clipFragment),
      uniforms: {
        clip_planes: { value: this.clipPlanes },
        clip_mode: this.clipMode,
        lantern: this.lantern,
        viewport_size: { value: this.viewport },
        inverse_projection: { value: this.inverseProjection },
        projection: { value: this.projection },
        scene_depth: { value: this.target.depthTexture },
        stroke_width: { value: CONFIG.thickness },
        radius: { value: CONFIG.playerRadius },
        ...extra,
      },
      side: THREE.DoubleSide,
      depthFunc: THREE.LessEqualDepth,
      toneMapped: false,
    });
    this.materials.add(material);
    return material;
  }
}
