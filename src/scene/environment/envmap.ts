/**
 * Отражения дрона из неба пресета: купол с тем же шейдером (линейный свет,
 * без наложений) → PMREM в рендерере дрона. Купол повёрнут так, что
 * направления совпадают с системой камеры дрона (камера фона наклонена на
 * pitch/yaw, камера дрона смотрит строго в −Z).
 */
import {
  BackSide,
  Matrix3,
  Matrix4,
  Euler,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { Atmosphere, PresetDef } from './presets.ts';
import { skyUniforms } from './sky-model.ts';
import { DOME_FRAG, DOME_VERT } from './glsl.ts';
import { featureDefines, makeSkyUniforms, writeSky, type CloudQuality } from './uniforms.ts';

const DEG = Math.PI / 180;

/**
 * Запекатель отражений: один купол, один материал и один PMREMGenerator на
 * всё время жизни сцены. Раньше каждая пересборка создавала и удаляла
 * материал и генератор — шейдеры компилировались заново (всплески 300–900 мс
 * на встроенной графике, docs/qa/report-2.md П1-2). Программа пересобирается
 * только при смене #define (другой пресет или качество облаков).
 */
export class SkyEnvBaker {
  private renderer: WebGLRenderer;
  private pmrem: PMREMGenerator;
  private uniforms = makeSkyUniforms();
  private geo = new SphereGeometry(5, 32, 16);
  private material: ShaderMaterial | null = null;
  private definesKey = '';
  private scene = new Scene();
  private mesh: Mesh | null = null;
  private rot = new Matrix4();

  constructor(renderer: WebGLRenderer) {
    this.renderer = renderer;
    this.pmrem = new PMREMGenerator(renderer);
  }

  /** Новая текстура отражений (старую освобождает вызывающий). */
  bake(def: PresetDef, atmo: Atmosphere, opts: BakeOptions = {}): Texture {
    const defines = { ...featureDefines(def, opts.clouds ?? null), ENV_LINEAR: '' };
    const key = JSON.stringify(defines);
    if (!this.material || key !== this.definesKey) {
      this.material?.dispose();
      this.material = new ShaderMaterial({
        vertexShader: DOME_VERT,
        fragmentShader: DOME_FRAG,
        uniforms: this.uniforms,
        defines,
        side: BackSide,
        depthTest: false,
        depthWrite: false,
      });
      this.definesKey = key;
      if (this.mesh) this.scene.remove(this.mesh);
      this.mesh = new Mesh(this.geo, this.material);
      this.scene.add(this.mesh);
    }
    writeSky(this.uniforms, skyUniforms(def, atmo));
    this.rot.makeRotationFromEuler(new Euler(atmo.pitch * DEG, -atmo.yaw * DEG, 0, 'YXZ'));
    (this.uniforms.uViewToWorld?.value as Matrix3).setFromMatrix4(this.rot);
    (this.uniforms.uEnvGain as { value: number }).value = opts.gain ?? 1;
    return this.pmrem.fromScene(this.scene, 0.02, 0.1, 20, { size: opts.size ?? 256 }).texture;
  }

  dispose(): void {
    this.material?.dispose();
    this.geo.dispose();
    this.pmrem.dispose();
  }
}

export interface BakeOptions {
  gain?: number;
  /** Размер грани PMREM (128 на слабых машинах). */
  size?: number;
  clouds?: CloudQuality | null;
}

/** Разовое запекание (создаёт и освобождает свой запекатель). Для постеров и демо. */
export function createSkyEnvMap(
  renderer: WebGLRenderer,
  def: PresetDef,
  atmo: Atmosphere,
  gain = 1,
): Texture {
  const baker = new SkyEnvBaker(renderer);
  const tex = baker.bake(def, atmo, { gain });
  baker.dispose();
  return tex;
}
