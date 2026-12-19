/* global console, process, Buffer */
/**
 * Проверка временных 3D-витрин проектов (роль 5Б) без браузера:
 *   node assets/models/src/projects/check-projects-5b.mjs [slug …] [--render DIR]
 *
 * Для каждого assets/models/projects/<slug>.glb:
 *  1) заголовок GLB (магия, версия, длина, чанки JSON/BIN), JSON парсится;
 *  2) размер ≤ 600 000 Б, треугольников 5–40 тыс., текстур нет;
 *  3) узлы: корень = slug, `assembly`, ≥ 2 `part_*` с extras.explode,
 *     3–4 `hotspot_*`, extras.label — только подтверждённая подпись копирайтера
 *     (docs/copy/showcase.json, без `_check`), нет имён logo/text/decal;
 *  4) клипы: `explode` + собственный клип; каждый трек ссылается на узел;
 *  5) загрузка через GLTFLoader (three), центр габарита ≈ 0, AnimationMixer
 *     проигрывает каждый клип без ошибок;
 *  6) --render DIR — грубые кадры программным растеризатором (Ламберт +
 *     блик, без PBR): исходный вид и середина/конец клипов. Не вид сайта.
 */
import { readFileSync, writeFileSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { AnimationMixer, Box3, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { copyLabel } from './lib/labels.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../projects');

const SPEC = {
  'imu-driver-esp32': { clip: 'tilt', hotspots: ['hotspot_module', 'hotspot_imu', 'hotspot_axes', 'hotspot_bus'], nodes: ['axis_label_x', 'axis_label_y', 'axis_label_z'] },
  'pcb-business-card': { clip: 'flip', hotspots: ['hotspot_contacts', 'hotspot_touch_pads', 'hotspot_leds', 'hotspot_battery'] },
  'rfid-watch-strap': { clip: 'reveal', hotspots: ['hotspot_watch_case', 'hotspot_strap', 'hotspot_coil', 'hotspot_chip'] },
  'soldering-guide-ipc-a-610d': { clip: 'iron_touch', hotspots: ['hotspot_tht_joint', 'hotspot_smd_joint', 'hotspot_gullwing', 'hotspot_iron_tip'] },
};
const MAX_BYTES = 600_000;
const TRI_MIN = 5_000;
const TRI_MAX = 40_000;

const args = process.argv.slice(2);
const ri = args.indexOf('--render');
const renderDir = ri >= 0 ? resolve(args[ri + 1]) : null;
const writeManifest = args.includes('--manifest');
const manifest = [];
const slugs = args.filter((a, i) => !a.startsWith('--') && (ri < 0 || i !== ri + 1));
const list = slugs.length ? slugs : Object.keys(SPEC);

let fail = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`);
  if (!cond) fail++;
};

for (const slug of list) {
  const file = resolve(dir, `${slug}.glb`);
  console.log(`\n${slug}  (${file})`);
  const spec = SPEC[slug];
  ok(!!spec, 'slug известен проверке');
  let buf;
  try {
    buf = readFileSync(file);
  } catch {
    ok(false, 'файл есть');
    continue;
  }
  /* 1. заголовок */
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  ok(dv.getUint32(0, true) === 0x46546c67, 'магия glTF');
  ok(dv.getUint32(4, true) === 2, 'версия 2');
  ok(dv.getUint32(8, true) === buf.byteLength, 'длина в заголовке = размер файла');
  const jsonLen = dv.getUint32(12, true);
  ok(dv.getUint32(16, true) === 0x4e4f534a, 'чанк JSON');
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)));
  ok(dv.getUint32(20 + jsonLen + 4, true) === 0x004e4942, 'чанк BIN');

  /* 2. размер, треугольники */
  const bytes = statSync(file).size;
  ok(bytes <= MAX_BYTES, `размер ${bytes} Б (${(bytes / 1024).toFixed(1)} КиБ) ≤ ${MAX_BYTES} Б`);
  let tris = 0;
  for (const m of json.meshes)
    for (const p of m.primitives)
      tris += (p.indices !== undefined ? json.accessors[p.indices].count : json.accessors[p.attributes.POSITION].count) / 3;
  ok(tris >= TRI_MIN && tris <= TRI_MAX, `треугольников ${tris} (${TRI_MIN}–${TRI_MAX})`);
  ok(!json.textures?.length && !json.images?.length, 'текстур и картинок нет');
  console.log(
    `  узлов ${json.nodes.length}, мешей ${json.meshes.length}, материалов ${json.materials.length}; расширения: ${(json.extensionsUsed ?? []).join(', ') || '—'}`,
  );

  /* 3. узлы */
  const names = json.nodes.map((n) => n.name ?? '');
  const rootIdx = json.scenes[json.scene ?? 0].nodes;
  ok(rootIdx.length === 1 && names[rootIdx[0]] === slug, `корень сцены = «${slug}»`);
  ok(names.includes('assembly'), 'узел assembly');
  const parts = json.nodes.filter((n) => n.name?.startsWith('part_'));
  ok(parts.length >= 2 && parts.every((n) => Array.isArray(n.extras?.explode)), `части part_*: ${parts.length}, у всех extras.explode`);
  const hs = json.nodes.filter((n) => n.name?.startsWith('hotspot_'));
  ok(
    hs.length >= 3 && hs.length <= 4 && hs.every((n) => n.mesh === undefined),
    `якоря hotspot_*: ${hs.length} (3–4), пустые`,
  );
  const lbBad = hs.filter((n) => JSON.stringify(n.extras?.label ?? null) !== JSON.stringify(copyLabel(slug, n.name.replace(/^hotspot_/, ''))));
  ok(lbBad.length === 0, `extras.label = подтверждённые подписи docs/copy/showcase.json (без подписи: ${hs.filter((n) => !n.extras?.label).map((n) => n.name).join(', ') || '—'})${lbBad.length ? '; расходятся: ' + lbBad.map((n) => n.name).join(', ') : ''}`);
  for (const h of spec?.hotspots ?? []) ok(names.includes(h), `якорь ${h}`);
  for (const h of spec?.nodes ?? []) ok(names.includes(h), `узел ${h}`);
  const pp = json.nodes.find((n) => n.name === 'pose_passport');
  ok(!!pp && pp.mesh === undefined && Array.isArray(pp.translation), 'узел pose_passport (ракурс ¾)');
  ok(
    json.nodes.every((n, i) => n.mesh === undefined || !(json.animations ?? []).some((a) => a.channels.some((c) => c.target.node === i))),
    'анимируются только пустые узлы/группы (квантование меша не ломается)',
  );
  const bad = names.filter((n) => /logo|text|decal|brand/i.test(n));
  ok(bad.length === 0, 'нет узлов с надписями/логотипами');
  ok(new Set(names.filter(Boolean)).size === names.filter(Boolean).length, 'имена узлов уникальны');
  const rootExtras = json.nodes[rootIdx[0]].extras ?? {};
  ok(rootExtras.temporary === true && rootExtras.slug === slug, 'extras корня: temporary, slug');
  console.log(`  части: ${parts.map((n) => n.name).join(', ')}`);
  console.log(`  якоря: ${hs.map((n) => n.name).join(', ')}`);
  console.log(`  материалы: ${json.materials.map((m) => m.name + (m.alphaMode === 'BLEND' ? '(BLEND)' : '')).join(', ')}`);

  /* 4. клипы */
  const anims = json.animations ?? [];
  const animNames = anims.map((a) => a.name);
  ok(animNames.includes('explode'), 'клип explode');
  if (spec) ok(animNames.includes(spec.clip), `клип ${spec.clip}`);
  ok(
    anims.every((a) => a.channels.every((c) => c.target.node !== undefined && json.nodes[c.target.node])),
    'все каналы клипов указывают на узлы',
  );
  console.log(`  клипы: ${anims.map((a) => `${a.name}(${a.channels.length})`).join(', ')}`);

  /* 5. GLTFLoader + AnimationMixer */
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
  const box = new Box3().setFromObject(gltf.scene, true);
  const c = box.getCenter(new Vector3());
  const s = box.getSize(new Vector3());
  ok(c.length() < 0.02 * s.length(), `центр габарита ≈ 0 (${c.toArray().map((v) => v.toFixed(3)).join(', ')})`);
  console.log(`  габарит ${s.x.toFixed(3)} × ${s.y.toFixed(3)} × ${s.z.toFixed(3)} ед. (= ${(s.x * 100).toFixed(0)} × ${(s.y * 100).toFixed(0)} × ${(s.z * 100).toFixed(0)} мм)`);
  let mixOk = true;
  for (const clip of gltf.animations) {
    try {
      const mixer = new AnimationMixer(gltf.scene);
      const act = mixer.clipAction(clip);
      act.play();
      mixer.update(clip.duration * 0.5);
      act.stop();
      if (clip.tracks.length === 0) mixOk = false;
    } catch (e) {
      mixOk = false;
      console.log('    ', clip.name, e.message);
    }
  }
  ok(mixOk && gltf.animations.length >= 2, `AnimationMixer проигрывает клипы (${gltf.animations.length})`);

  /* запись для manifest (передаётся 3D-5А) */
  const titleOf = rootExtras.title ?? {};
  manifest.push({
    slug,
    file: `projects/${slug}.glb`,
    temporary: true,
    title: titleOf,
    bytes,
    triangles: tris,
    size: s.toArray().map((v) => +v.toFixed(4)),
    units: 'mm*0.01',
    up: '+Y',
    front: '+Z',
    explodeNodes: json.nodes.filter((n) => Array.isArray(n.extras?.explode)).map((n) => n.name),
    hotspots: hs.map((n) => ({ id: n.name.replace(/^hotspot_/, ''), node: n.name, ...(n.extras?.label ? { label: n.extras.label } : {}) })),
    posePassport: 'pose_passport',
    clips: gltf.animations.map((c) => ({ name: c.name, duration: +c.duration.toFixed(3), loop: c.name !== 'explode' })),
    previews: [],
    source: `assets/models/src/projects/${slug}.mjs`,
    author: { ru: 'Команда сайта (3D-5Б), построено кодом (three.js)', en: 'Site team (3D-5B), built with code (three.js)' },
  });

  /* 6. кадры */
  if (renderDir) {
    mkdirSync(renderDir, { recursive: true });
    const views = [['hero', -32, 34], ['top', 0, 88], ['side', -90, 8], ['under', -32, -38]];
    for (const [name, yaw, pitch] of views) writeFileSync(resolve(renderDir, `${slug}-${name}.png`), render(gltf.scene, yaw, pitch, 1200, 800));
    for (const clip of gltf.animations) {
      const mixer = new AnimationMixer(gltf.scene);
      const act = mixer.clipAction(clip);
      act.play();
      mixer.setTime(clip.name === 'explode' ? clip.duration * 0.999 : clip.duration * 0.25);
      writeFileSync(resolve(renderDir, `${slug}-clip-${clip.name}.png`), render(gltf.scene, -32, 34, 1200, 800));
      act.stop();
      mixer.setTime(0);
      mixer.uncacheRoot(gltf.scene);
    }
    console.log(`  кадры: ${renderDir}/${slug}-*.png`);
  }
}
if (writeManifest && !fail) {
  const { readdirSync, existsSync } = await import('node:fs');
  // Кадры для режима без WebGL — постеры (posters.mjs): <slug>.webp и <slug>-exploded.webp.
  const prev = existsSync(resolve(dir, 'poster')) ? readdirSync(resolve(dir, 'poster')) : [];
  for (const m of manifest) m.previews = [`${m.slug}.webp`, `${m.slug}-exploded.webp`].filter((f) => prev.includes(f)).map((f) => `projects/poster/${f}`);
  writeFileSync(resolve(dir, 'manifest-5b.json'), JSON.stringify({ version: 1, by: '3D-5Б', models: manifest }, null, 2) + '\n');
  console.log(`manifest: ${resolve(dir, 'manifest-5b.json')}`);
}
console.log(fail ? `\nОШИБОК: ${fail}` : '\nвсё в порядке');
process.exit(fail ? 1 : 0);

/* Программный растеризатор (ортогональный, без PBR) — только для формы. */
function render(scene, yawDeg, pitchDeg, W, H) {
  const D = Math.PI / 180;
  const rot = new Matrix4().makeRotationX(pitchDeg * D).multiply(new Matrix4().makeRotationY(yawDeg * D));
  scene.updateMatrixWorld(true);
  const tris = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const g = o.geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const idx = g.index;
    const m = rot.clone().multiply(o.matrixWorld);
    const nm = new Matrix4().extractRotation(m);
    const P = [];
    const N = [];
    const a = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      P.push(a.fromBufferAttribute(pos, i).applyMatrix4(m).clone());
      N.push(a.fromBufferAttribute(nor, i).applyMatrix4(nm).normalize().clone());
    }
    const mat = o.material;
    const col = mat.color.clone().convertLinearToSRGB();
    const em = mat.emissive && mat.emissiveIntensity ? mat.emissive.clone().convertLinearToSRGB().multiplyScalar(Math.min(1, 0.25 * mat.emissiveIntensity)) : null;
    const alpha = mat.transparent ? mat.opacity : 1;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i;
      const ib = idx ? idx.getX(i + 1) : i + 1;
      const ic = idx ? idx.getX(i + 2) : i + 2;
      tris.push({ p: [P[ia], P[ib], P[ic]], n: [N[ia], N[ib], N[ic]], col, em, alpha, metal: mat.metalness, rough: mat.roughness });
    }
  });
  const bb = new Box3();
  for (const t of tris) for (const p of t.p) bb.expandByPoint(p);
  const c = bb.getCenter(new Vector3());
  const sz = bb.getSize(new Vector3());
  const scale = 0.88 * Math.min(W / sz.x, H / sz.y);
  const zbuf = new Float32Array(W * H).fill(-Infinity);
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W) / H;
    img[i * 3] = 0.86 - 0.12 * y;
    img[i * 3 + 1] = 0.89 - 0.12 * y;
    img[i * 3 + 2] = 0.93 - 0.1 * y;
  }
  const L = new Vector3(-0.45, 0.8, 0.4).normalize();
  const Hh = L.clone().add(new Vector3(0, 0, 1)).normalize();
  const shade = (t, nrm) => {
    const ndl = Math.max(0, nrm.dot(L));
    const amb = 0.3 + 0.2 * Math.max(0, nrm.y);
    const env = t.metal > 0.5 ? 0.35 + 0.4 * Math.max(0, nrm.y) : 0;
    const spec = Math.pow(Math.max(0, nrm.dot(Hh)), lerp(8, 140, 1 - t.rough)) * (0.2 + 0.7 * t.metal);
    const k = 1 - 0.55 * t.metal;
    const base = [t.col.r, t.col.g, t.col.b];
    return base.map((b, j) => b * (amb + 0.85 * ndl * k + env) + spec + (t.em ? [t.em.r, t.em.g, t.em.b][j] : 0));
  };
  const draw = (t) => {
    const sp = t.p.map((p) => [W / 2 + (p.x - c.x) * scale, H / 2 - (p.y - c.y) * scale, p.z]);
    const [A, B, C] = sp;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    t.back = t.alpha < 1 && area > 0;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
        const i = y * W + x;
        if (z <= zbuf[i]) continue;
        let nn = t.n[0].clone().multiplyScalar(w0).addScaledVector(t.n[1], w1).addScaledVector(t.n[2], w2).normalize();
        if (nn.z < 0) nn = nn.negate();
        const col = shade(t, nn);
        if (t.alpha < 1) {
          if (t.back) continue;
          for (let j = 0; j < 3; j++) img[i * 3 + j] = img[i * 3 + j] * (1 - t.alpha) + col[j] * t.alpha;
          continue;
        }
        zbuf[i] = z;
        for (let j = 0; j < 3; j++) img[i * 3 + j] = col[j];
      }
  };
  const glass = [];
  for (const t of tris) if (t.alpha < 1) glass.push(t);
  else draw(t);
  glass.sort((a, b) => a.p[0].z - b.p[0].z);
  for (const t of glass) draw(t);
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++)
      for (let j = 0; j < 3; j++) raw[y * (W * 3 + 1) + 1 + x * 3 + j] = Math.round(Math.min(1, Math.max(0, img[(y * W + x) * 3 + j])) * 255);
  }
  return png(raw, W, H);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function png(raw, W, H) {
  const table = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const cr = Buffer.alloc(4);
    cr.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, cr]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
