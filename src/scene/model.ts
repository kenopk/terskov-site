/**
 * Загрузка модели дрона: GLB из assets/models (если файл есть) или
 * процедурная заглушка (./stub.ts). Подготовка — ./rig.ts.
 */
import type { Object3D } from 'three';
import type { SceneConfig } from './config.ts';
import { rigModel, type DroneModel } from './rig.ts';
import { buildStub } from './stub.ts';

export type { DroneModel, Propeller } from './rig.ts';

/*
 * Модели ищутся через glob: файл попадает в сборку с хэшем в имени (как любой
 * ассет Vite), а если файла нет — glob пуст и сцена строит заглушку. Без
 * правки scripts/build.mjs и без 404 на отсутствующий файл.
 */
const modelUrls = import.meta.glob<string>('/assets/models/*.glb', {
  query: '?url',
  import: 'default',
});

/** Ключ glob для пути из конфига: 'assets/models/drone.glb' → '/assets/models/drone.glb'. */
export function globKey(src: string): string {
  return '/' + src.replace(/^\.?\/+/, '');
}

async function loadGlb(cfg: SceneConfig, signal: AbortSignal): Promise<Object3D | null> {
  const loadUrl = modelUrls[globKey(cfg.modelSrc)];
  if (!loadUrl) return null;
  // Без MeshoptDecoder (ТЗ v3, облегчение): ни один .glb не использует
  // EXT_meshopt_compression; квантование KHR_mesh_quantization GLTFLoader читает сам.
  const [{ GLTFLoader }, url] = await Promise.all([
    import('three/examples/jsm/loaders/GLTFLoader.js'),
    loadUrl(),
  ]);
  if (signal.aborted) return null;
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
}

export async function loadDroneModel(cfg: SceneConfig, signal: AbortSignal): Promise<DroneModel> {
  let model: Object3D | null;
  let kind: DroneModel['kind'] = 'glb';
  let blurDiscs: Object3D[] = [];
  try {
    model = await loadGlb(cfg, signal);
  } catch (err) {
    console.warn('[scene] drone.glb не загрузился, показываю заглушку', err);
    model = null;
  }
  if (!model) {
    const stub = buildStub(cfg.stub, cfg.airframe);
    model = stub.root;
    blurDiscs = stub.blurDiscs;
    kind = 'stub';
  }
  return rigModel(model, cfg, kind, blurDiscs);
}
