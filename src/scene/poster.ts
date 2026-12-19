/**
 * Постеры: кадр модели проекта (собран / разобран) и статичный кадр дрона
 * для режима без WebGL. Рисует на своём временном холсте (отдельный
 * WebGL-контекст создаётся на время кадра и сразу освобождается), тем же
 * студийным светом и тем же ракурсом, что и витрина.
 *
 * Как получить файлы (full-stack): docs/scene/poster-tool/ — страница,
 * которая рисует все постеры и даёт скачать webp (docs/scene/README.md).
 */
import {
  ACESFilmicToneMapping,
  BackSide,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  NoToneMapping,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type IUniform,
} from 'three';
import type { Lang } from '../content/schema';
import { readSceneConfig, resolveSections } from './config.ts';
import { fillHeroZone, placePose, type PoseRig } from './fit.ts';
import { sizeForHeroFraction } from './math.ts';
import { loadDroneModel } from './model.ts';
import { readProjectSpec, showcasePhase, placeInZone, type Rect } from './showcase-math.ts';
import { applyExplode, createStudio, prepareModel } from './studio.ts';
import {
  SkyEnvBaker,
  droneLighting,
  featureDefines,
  makeSkyUniforms,
  readEnvironmentConfig,
  sectionAtmospheres,
  writeSky,
} from './environment/index.ts';
import { skyUniforms } from './environment/sky-model.ts';
import { DOME_FRAG, DOME_VERT } from './environment/glsl.ts';
import motionTokens from '../../motion-tokens.json';

const DEG = Math.PI / 180;

export interface PosterOutput {
  /** 'blob' — URL.createObjectURL (освободить URL.revokeObjectURL), 'dataURL' — строка data:. */
  as?: 'blob' | 'dataURL';
  type?: 'image/webp' | 'image/png' | 'image/jpeg';
  quality?: number;
}

function makeRenderer(width: number, height: number): WebGLRenderer {
  const canvas = document.createElement('canvas');
  const r = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    premultipliedAlpha: false,
    preserveDrawingBuffer: true,
  });
  r.setPixelRatio(1);
  r.setSize(width, height, false);
  r.setClearColor(0x000000, 0);
  r.outputColorSpace = SRGBColorSpace;
  r.toneMapping = ACESFilmicToneMapping;
  return r;
}

async function output(canvas: HTMLCanvasElement, o: PosterOutput): Promise<string> {
  const type = o.type ?? 'image/webp';
  const q = o.quality ?? 0.9;
  if (o.as === 'dataURL') return canvas.toDataURL(type, q);
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, type, q));
  if (!blob) throw new Error('[poster] toBlob вернул null');
  return URL.createObjectURL(blob);
}

function release(r: WebGLRenderer): void {
  r.dispose();
  r.forceContextLoss();
}

export interface ProjectPosterOptions extends PosterOutput {
  /** URL GLB проекта. */
  url: string;
  /** manifest.json как есть и ключ проекта в нём. */
  manifest: unknown;
  manifestKey: string;
  state: 'assembled' | 'exploded';
  width?: number;
  height?: number;
  /** Доля меньшей стороны кадра, которую занимает сфера модели. */
  fill?: number;
}

/** Постер модели проекта: «паспортный» ракурс, студийный свет, прозрачный фон. */
export async function renderProjectPoster(o: ProjectPosterOptions): Promise<string> {
  const spec = readProjectSpec(o.manifest, o.manifestKey);
  if (!spec) throw new Error(`[poster] нет записи manifest «${o.manifestKey}»`);
  const width = o.width ?? 1200;
  const height = o.height ?? 900;
  const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(o.url);
  const renderer = makeRenderer(width, height);
  const studio = createStudio(spec.camera.fovDeg || 30);
  try {
    const model = prepareModel(gltf.scene, spec, null);
    studio.ensureEnv(renderer);
    studio.setModel(model);
    studio.camera.aspect = width / height;
    studio.camera.updateProjectionMatrix();
    const exploded = o.state === 'exploded';
    const phase = showcasePhase(0.5, true, exploded ? 1 : 0);
    applyExplode(model, phase.explode, true);
    const zone: Rect = { x0: 0, y0: 0, x1: width, y1: height };
    const place = placeInZone(zone, { width, height }, studio.camera.fov, 1, o.fill ?? 0.9);
    studio.pose(model, phase, place, { width, height, viewHeight: height });
    renderer.toneMapping = studio.toneMapping;
    renderer.toneMappingExposure = studio.exposure;
    renderer.render(studio.scene, studio.camera);
    const url = await output(renderer.domElement, o);
    model.dispose();
    return url;
  } finally {
    studio.dispose();
    release(renderer);
  }
}

export interface DronePosterOptions extends PosterOutput {
  /** content/drone.config.json как есть. */
  droneConfig: unknown;
  width?: number;
  height?: number;
  /** Зона дрона в долях кадра (как data-scene-zone); по умолчанию — десктоп концепта. */
  zone?: Rect;
  /** Нарисовать под дроном небо героя (stratosphere); иначе прозрачный фон. */
  withSky?: boolean;
  lang?: Lang;
}

/**
 * Статичный кадр дрона в позе героя (для режима без WebGL и превью): GLB
 * или заглушка, свет и отражения из неба героя, силуэт заполняет зону.
 */
export async function renderDronePoster(o: DronePosterOptions): Promise<string> {
  const width = o.width ?? 1920;
  const height = o.height ?? 1080;
  const zf = o.zone ?? { x0: 0.42, x1: 0.955, y0: 0.09, y1: 0.43 };
  const cfg = readSceneConfig(o.droneConfig, motionTokens);
  const ac = new AbortController();
  const model = await loadDroneModel(cfg, ac.signal);
  const renderer = makeRenderer(width, height);
  renderer.toneMapping = ACESFilmicToneMapping;
  const baker = new SkyEnvBaker(renderer);
  const disposables: { dispose(): void }[] = [baker];
  try {
    const envCfg = readEnvironmentConfig(
      (o.droneConfig as { environment?: unknown } | null)?.environment,
      'stratosphere',
    );
    const def = envCfg.def;
    if (!def) throw new Error('[poster] пресет stratosphere не найден');
    const atmo = sectionAtmospheres(def, ['hero'])[0];
    if (!atmo) throw new Error('[poster] нет атмосферы героя');

    // Небо (как фон WebGL): купол с шейдером фона, выход — сразу sRGB.
    if (o.withSky) {
      const skyScene = new Scene();
      const u = makeSkyUniforms();
      writeSky(u, skyUniforms(def, atmo));
      (u.uTime as IUniform).value = 8;
      const mat = new ShaderMaterial({
        vertexShader: DOME_VERT,
        fragmentShader: DOME_FRAG,
        uniforms: u,
        defines: featureDefines(def),
        side: BackSide,
        depthTest: false,
        depthWrite: false,
      });
      const geo = new SphereGeometry(1, 64, 32);
      disposables.push(mat, geo);
      skyScene.add(new Mesh(geo, mat));
      const skyCam = new PerspectiveCamera(def.fovDeg, width / height, 0.05, 10);
      skyCam.rotation.set(atmo.pitch * DEG, -atmo.yaw * DEG, 0, 'YXZ');
      skyCam.updateMatrixWorld();
      const tm = renderer.toneMapping;
      renderer.toneMapping = NoToneMapping; // шейдер фона уже отдаёт цвет дисплея
      renderer.render(skyScene, skyCam);
      renderer.toneMapping = tm;
    }

    // Дрон: та же иерархия узлов, что у сцены (fit.ts), поза героя из конфига.
    const scene = new Scene();
    const camera = new PerspectiveCamera(cfg.camera.fovDeg, width / height, 0.1, 100);
    const rig: PoseRig = {
      posNode: new Group(),
      bankNode: new Group(),
      attNode: new Group(),
      wingBankNode: new Group(),
      model: model.root,
      hull: model.hull,
    };
    rig.attNode.rotation.order = 'ZXY';
    rig.posNode.add(rig.bankNode);
    rig.bankNode.add(rig.attNode);
    rig.attNode.add(rig.wingBankNode);
    rig.wingBankNode.add(model.root);
    scene.add(rig.posNode);
    const sections = resolveSections([{ id: 'hero', textSide: 'left' }], cfg.sections, cfg.airframe);
    const hero = sections[0]?.pose ?? cfg.sections[0]?.pose;
    if (!hero) throw new Error('[poster] нет позы героя');
    const sizeMul = sizeForHeroFraction(
      cfg.camera.heroHeightFraction,
      hero.depth,
      hero.scale,
      cfg.normalizeRadius,
      cfg.camera.fovDeg,
    );
    const view = { width, height, fovDeg: cfg.camera.fovDeg };
    const zone = { x0: zf.x0 * width, x1: zf.x1 * width, y0: zf.y0 * height, y1: zf.y1 * height };
    const fit = fillHeroZone({
      rig,
      camera,
      view,
      pose: hero,
      baseScale: hero.scale * sizeMul,
      zone,
      margin: cfg.camera.safeMargin * Math.min(width, height),
      motionPad: 0,
      maxK: cfg.camera.heroMaxFraction / cfg.camera.heroHeightFraction,
      avoid: [],
      pad: 0,
    });
    placePose(rig, { ...hero, x: hero.x + fit.dx, y: hero.y + fit.dy }, hero.scale * sizeMul * fit.k, view);
    // Винты: диски размытия как в висении.
    for (const p of model.propellers) for (const d of p.blur) d.visible = p.kind === 'lift';

    const l = droneLighting(def, atmo);
    const key = new DirectionalLight(0xffffff, cfg.lighting.sunIntensity * l.keyIntensity);
    key.color.setRGB(l.keyColor[0], l.keyColor[1], l.keyColor[2]);
    const keyDir = new Vector3(l.keyDir[0], l.keyDir[1], l.keyDir[2]).normalize();
    key.position.copy(rig.posNode.position).addScaledVector(keyDir, 6);
    key.target.position.copy(rig.posNode.position);
    const rim = new DirectionalLight(0xffffff, l.rimIntensity);
    rim.color.setRGB(l.rimColor[0], l.rimColor[1], l.rimColor[2]);
    rim.position.copy(rig.posNode.position).addScaledVector(new Vector3(l.rimDir[0], l.rimDir[1], l.rimDir[2]), 6);
    rim.target.position.copy(rig.posNode.position);
    const hemi = new HemisphereLight(0xffffff, 0x000000, cfg.lighting.hemiIntensity * l.hemiIntensity);
    hemi.color.setRGB(l.hemiSky[0], l.hemiSky[1], l.hemiSky[2]);
    hemi.groundColor.setRGB(l.hemiGround[0], l.hemiGround[1], l.hemiGround[2]);
    scene.add(key, key.target, rim, rim.target, hemi);
    const envTex = baker.bake(def, atmo, { size: 256 });
    disposables.push(envTex);
    scene.environment = envTex;
    scene.environmentIntensity = cfg.lighting.envIntensity;
    renderer.toneMappingExposure = cfg.lighting.exposure;
    renderer.autoClear = !o.withSky;
    renderer.clearDepth();
    renderer.render(scene, camera);
    renderer.autoClear = true;
    return await output(renderer.domElement, o);
  } finally {
    model.dispose();
    for (const d of disposables) d.dispose();
    release(renderer);
  }
}
