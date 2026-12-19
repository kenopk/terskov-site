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
import { featureDefines, makeSkyUniforms, writeSky } from './uniforms.ts';

const DEG = Math.PI / 180;

export function createSkyEnvMap(
  renderer: WebGLRenderer,
  def: PresetDef,
  atmo: Atmosphere,
  gain = 1,
): Texture {
  const uniforms = makeSkyUniforms();
  writeSky(uniforms, skyUniforms(def, atmo));
  const rot = new Matrix4().makeRotationFromEuler(
    new Euler(atmo.pitch * DEG, -atmo.yaw * DEG, 0, 'YXZ'),
  );
  (uniforms.uViewToWorld?.value as Matrix3).setFromMatrix4(rot);
  (uniforms.uEnvGain as { value: number }).value = gain;
  const material = new ShaderMaterial({
    vertexShader: DOME_VERT,
    fragmentShader: DOME_FRAG,
    uniforms,
    defines: { ...featureDefines(def), ENV_LINEAR: '' },
    side: BackSide,
    depthTest: false,
    depthWrite: false,
  });
  const geo = new SphereGeometry(5, 32, 16);
  const mesh = new Mesh(geo, material);
  const scene = new Scene();
  scene.add(mesh);
  const pmrem = new PMREMGenerator(renderer);
  const tex = pmrem.fromScene(scene, 0.02, 0.1, 20).texture;
  pmrem.dispose();
  geo.dispose();
  material.dispose();
  return tex;
}
