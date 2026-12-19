/**
 * Процедурные заглушки — пока нет assets/models/drone.glb. buildStub выбирает
 * схему по airframe (drone.config.json, см. config.ts → readAirframe):
 * 'vtol' (по умолчанию) — самолётный квадроплан, ./stub-vtol.ts;
 * 'quad' — прежний квадрокоптер (ниже).
 *
 * Квадрокоптер:
 * Спецификация: assets/models/README.md §4 и drone.config.json →
 * fallback.procedural. Размеры условные (метры), НЕ характеристики дрона;
 * после построения модель проходит ту же нормализацию, что и GLB.
 * Узлы винтов называются prop_0..prop_3 — их находит propellers.mode = auto.
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  type BufferGeometry,
  type Material,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { num, type Airframe } from './config.ts';
import { buildVtolStub } from './stub-vtol.ts';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const DEG = Math.PI / 180;
const SEG = 28;

function material(
  spec: unknown,
  fallback: { color: string; roughness: number; metalness: number },
) {
  const s = o(spec);
  return new MeshStandardMaterial({
    color: typeof s.color === 'string' ? s.color : fallback.color,
    roughness: num(s.roughness, fallback.roughness),
    metalness: num(s.metalness, fallback.metalness),
  });
}

export interface StubResult {
  root: Group;
  /** Диски размытия винтов: видимы, пока винты крутятся. */
  blurDiscs: Mesh[];
}

export function buildStub(spec: Record<string, unknown>, airframe: Airframe = 'vtol'): StubResult {
  return airframe === 'quad' ? buildQuadStub(spec) : buildVtolStub(spec);
}

export function buildQuadStub(spec: Record<string, unknown>): StubResult {
  const body = o(spec.body);
  const top = o(spec.topPlate);
  const arms = o(spec.arms);
  const motors = o(spec.motors);
  const props = o(spec.propellers);
  const blur = o(props.blurDisc);
  const cam = o(spec.camera);
  const ant = o(spec.antenna);
  const m = o(spec.materials);

  const mat = {
    body: material(m.body, { color: '#2E3136', roughness: 0.55, metalness: 0.15 }),
    top: material(m.topPlate, { color: '#D9DADC', roughness: 0.4, metalness: 0 }),
    arms: material(m.arms, { color: '#1F2226', roughness: 0.7, metalness: 0.05 }),
    motors: material(m.motors, { color: '#9EA3A8', roughness: 0.35, metalness: 0.85 }),
    props: material(m.propellers, { color: '#1A1C1F', roughness: 0.45, metalness: 0 }),
    camera: material(m.camera, { color: '#111214', roughness: 0.3, metalness: 0.2 }),
    lens: material(m.lens, { color: '#0B0C0E', roughness: 0.05, metalness: 0 }),
  };
  const blurMat = material(m.propBlur, { color: '#1A1C1F', roughness: 1, metalness: 0 });
  blurMat.transparent = true;
  blurMat.opacity = num(blur.opacity, 0.1);
  blurMat.depthWrite = false;
  blurMat.side = DoubleSide;

  const root = new Group();
  root.name = 'drone-stub';
  const add = (parent: Group, geo: BufferGeometry, mt: Material, name: string) => {
    const mesh = new Mesh(geo, mt);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };

  // Корпус: нос по +Z.
  const bw = num(body.width, 0.07);
  const bh = num(body.height, 0.032);
  const bl = num(body.length, 0.11);
  const bevel = num(body.bevel, 0.006);
  add(root, new RoundedBoxGeometry(bw, bh, bl, 3, bevel), mat.body, 'body');

  const plate = add(
    root,
    new BoxGeometry(num(top.width, 0.06), num(top.height, 0.004), num(top.length, 0.09)),
    mat.top,
    'top_plate',
  );
  plate.position.y = num(top.offsetY, 0.018);

  // Лучи X-схемы и моторы.
  const reach = num(arms.centerToMotor, 0.125);
  const armW = num(arms.width, 0.012);
  const armT = num(arms.thickness, 0.005);
  const layout = Array.isArray(arms.layoutDeg)
    ? arms.layoutDeg.map((v) => num(v, 0))
    : [45, 135, 225, 315];
  const mr = num(motors.radius, 0.014);
  const mh = num(motors.height, 0.016);
  const bellR = num(motors.bellRadius, 0.0135);
  const bellH = num(motors.bellHeight, 0.006);

  const diameter = num(props.diameter, 0.127);
  const chord = num(props.chord, 0.012);
  const pThick = num(props.thickness, 0.0018);
  const pitch = num(props.pitchDeg, 12) * DEG;
  const hubR = num(props.hubRadius, 0.005);
  const blades = Math.max(2, Math.round(num(props.blades, 2)));

  const armGeo = new BoxGeometry(reach, armT, armW);
  const motorGeo = new CylinderGeometry(mr, mr, mh, SEG);
  const bellGeo = new CylinderGeometry(bellR * 0.8, bellR, bellH, SEG);
  const bladeLen = diameter / 2 - hubR;
  const bladeGeo = new BoxGeometry(bladeLen, pThick, chord);
  const hubGeo = new CylinderGeometry(hubR, hubR, bellH, 16);
  const discGeo = new CircleGeometry(num(blur.radius, diameter / 2), 48);
  const blurDiscs: Mesh[] = [];

  layout.forEach((deg, i) => {
    const a = deg * DEG;
    const dx = Math.cos(a);
    const dz = Math.sin(a);
    const arm = add(root, armGeo, mat.arms, `arm_${i}`);
    arm.position.set((dx * reach) / 2, 0, (dz * reach) / 2);
    arm.rotation.y = -a;

    const mx = dx * reach;
    const mz = dz * reach;
    const motorY = mh / 2;
    const motor = add(root, motorGeo, mat.motors, `motor_${i}`);
    motor.position.set(mx, motorY, mz);
    const bell = add(root, bellGeo, mat.motors, `motor_bell_${i}`);
    bell.position.set(mx, mh + bellH / 2, mz);

    const prop = new Group();
    prop.name = `prop_${i}`;
    prop.position.set(mx, mh + bellH + pThick, mz);
    root.add(prop);
    add(prop, hubGeo, mat.props, `prop_hub_${i}`);
    for (let b = 0; b < blades; b++) {
      const arm2 = new Group();
      arm2.rotation.y = (b / blades) * Math.PI * 2;
      prop.add(arm2);
      const blade = add(arm2, bladeGeo, mat.props, `prop_blade_${i}_${b}`);
      blade.position.x = hubR + bladeLen / 2;
      blade.rotation.x = pitch; // шаг лопасти
    }
    const disc = add(prop, discGeo, blurMat, `prop_blur_${i}`);
    disc.rotation.x = -Math.PI / 2;
    disc.visible = false;
    disc.castShadow = false;
    disc.receiveShadow = false;
    blurDiscs.push(disc);
  });

  // Камера на носу, наклон вверх.
  const cw = num(cam.width, 0.019);
  const ch = num(cam.height, 0.019);
  const cd = num(cam.depth, 0.016);
  const camGroup = new Group();
  camGroup.name = 'camera';
  camGroup.position.set(0, -bh * 0.05, bl / 2 + cd * 0.25);
  camGroup.rotation.x = -num(cam.tiltDeg, 20) * DEG;
  root.add(camGroup);
  add(camGroup, new BoxGeometry(cw, ch, cd), mat.camera, 'camera_body');
  const lensR = num(cam.lensRadius, 0.006);
  const lens = add(
    camGroup,
    new CylinderGeometry(lensR, lensR, cd * 0.3, 24),
    mat.lens,
    'camera_lens',
  );
  lens.rotation.x = Math.PI / 2;
  lens.position.z = cd / 2 + cd * 0.15;

  // Антенна на корме, наклон назад.
  const antLen = num(ant.length, 0.04);
  const antR = num(ant.radius, 0.0015);
  const tilt = num(ant.tiltDeg, 30) * DEG;
  const antenna = add(root, new CylinderGeometry(antR, antR, antLen, 10), mat.arms, 'antenna');
  antenna.rotation.x = -tilt;
  antenna.position.set(
    0,
    0.02 + (Math.cos(tilt) * antLen) / 2,
    -0.05 - (Math.sin(tilt) * antLen) / 2,
  );

  return { root, blurDiscs };
}
