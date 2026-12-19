/**
 * Диск солнца на холсте дрона (v10, QA-6 №1): один квад размером с ореол
 * (~200×200 px) в начале прохода дрона, край диска — аналитически (fwidth),
 * без текстур и без DOM. Квад в «непрозрачном» списке three с renderOrder
 * −1000 — рисуется первым, дрон ложится поверх; смешивание premultiplied,
 * как у холста (alpha: true, premultipliedAlpha: true).
 *
 * Цвет приходит уже в sRGB дисплея (sunDiscLook), поэтому шейдер не включает
 * тон-маппинг и перевод цвета three. Кадр — от фона (environment/index.ts →
 * onSun/sunFrame), координаты — CSS px окна.
 */
import { CustomBlending, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector2, Vector3 } from 'three';
import { HALO_RADII, HALO_STOPS, type SunFrame } from './environment/sun-sprite.ts';

const stop = (i: number) => {
  const s = HALO_STOPS[i] as readonly [number, number];
  return `vec2(${s[0].toFixed(3)}, ${s[1].toFixed(3)})`;
};

const VERT = /* glsl */ `
uniform vec2 uCenter;
uniform vec2 uView;
uniform float uHalo;
varying vec2 vPx;
void main() {
  vPx = position.xy * uHalo;
  vec2 px = uCenter + vPx;
  gl_Position = vec4(px.x / uView.x * 2.0 - 1.0, 1.0 - px.y / uView.y * 2.0, 0.0, 1.0);
}
`;

const FRAG = /* glsl */ `
uniform float uR;
uniform vec3 uColor;
uniform float uAlpha;
varying vec2 vPx;
float seg(float k, vec2 a, vec2 b) { return mix(a.y, b.y, clamp((k - a.x) / (b.x - a.x), 0.0, 1.0)); }
void main() {
  float d = length(vPx);
  // Край ±0,75 px экрана: fwidth даёт размер пикселя буфера в CSS px (холст бывает 0,5…1,5 DPR).
  float aa = max(0.75, fwidth(d) * 0.75);
  float disc = 1.0 - smoothstep(uR - aa, uR + aa, d);
  float k = d / uR;
  vec2 s0 = ${stop(0)}; vec2 s1 = ${stop(1)}; vec2 s2 = ${stop(2)}; vec2 s3 = ${stop(3)}; vec2 s4 = ${stop(4)};
  float halo = k <= s0.x ? s0.y : k <= s1.x ? seg(k, s0, s1) : k <= s2.x ? seg(k, s1, s2) : k <= s3.x ? seg(k, s2, s3) : seg(k, s3, s4);
  float a = (disc + halo * (1.0 - disc)) * uAlpha;
  if (a < 0.002) discard;
  gl_FragColor = vec4(uColor * a, a);
}
`;

export class SunDiscLayer {
  readonly mesh: Mesh;
  private readonly mat: ShaderMaterial;

  constructor() {
    this.mat = new ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: {
        uCenter: { value: new Vector2() },
        uView: { value: new Vector2(1, 1) },
        uHalo: { value: 1 },
        uR: { value: 1 },
        uColor: { value: new Vector3(1, 1, 1) },
        uAlpha: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      // «Непрозрачный» список + renderOrder: рисуется ДО дрона (прозрачные шли бы после).
      transparent: false,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor,
      blendDstAlpha: OneMinusSrcAlphaFactor,
      toneMapped: false,
    });
    this.mesh = new Mesh(new PlaneGeometry(2, 2), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    this.mesh.visible = false;
    this.mesh.matrixAutoUpdate = false;
  }

  /**
   * Поставить кадр. canvasOpacity — прозрачность холста дрона: при < 1 альфа
   * диска делится на неё (итог на экране — как у фона), при 0 рисовать нельзя.
   */
  set(frame: SunFrame | null, width: number, height: number, canvasOpacity: number): void {
    const u = this.mat.uniforms;
    if (!frame || canvasOpacity <= 0.01) {
      this.mesh.visible = false;
      return;
    }
    (u.uCenter?.value as Vector2).set(frame.x, frame.y);
    (u.uView?.value as Vector2).set(Math.max(1, width), Math.max(1, height));
    (u.uHalo as { value: number }).value = frame.r * HALO_RADII;
    (u.uR as { value: number }).value = frame.r;
    (u.uColor?.value as Vector3).set(frame.rgb[0], frame.rgb[1], frame.rgb[2]);
    (u.uAlpha as { value: number }).value = Math.min(1, frame.alpha / canvasOpacity);
    this.mesh.visible = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}
