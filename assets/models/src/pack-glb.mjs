/* global Buffer, console, process */
/**
 * Облегчение drone.glb без новых зависимостей (ТЗ v3, docs/architecture/v3-plan.md §1):
 * 1) узлы с matrix (GLTFExporter пишет её у объектов с matrixAutoUpdate = false)
 *    переводятся в translation/rotation/scale — иначе квантование их пропускает;
 * 2) KHR_mesh_quantization тем же quantizeGLB, что у моделей проектов
 *    (POSITION → int16, NORMAL → int8, деквантование в TRS листового узла).
 * GLTFLoader из three читает результат сам, без декодеров (meshopt не нужен).
 *
 *   node assets/models/src/pack-glb.mjs [вход.glb] [выход.glb]
 *   (по умолчанию assets/models/drone.glb на месте; build-vtol.mjs зовёт packGLB сам)
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { quantizeGLB } from './projects/lib/export.mjs';

const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function split(buf) {
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  return { json, bin: buf.subarray(binStart + 8, binStart + 8 + binLen) };
}

function join(json, bin) {
  let js = Buffer.from(JSON.stringify(json), 'utf8');
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const bn = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const head = Buffer.alloc(12);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + js.length + 8 + bn.length, 8);
  const ch = (len, type) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(len, 0);
    b.writeUInt32LE(type, 4);
    return b;
  };
  return Buffer.concat([head, ch(js.length, JSON_CHUNK), js, ch(bn.length, BIN_CHUNK), bn]);
}

/** matrix → TRS, если матрица без сдвига (проверка восстановлением, 1e-6). Возвращает число узлов. */
export function matrixToTRS(json) {
  let n = 0;
  for (const node of json.nodes ?? []) {
    if (!node.matrix) continue;
    const m = new Matrix4().fromArray(node.matrix);
    const t = new Vector3();
    const r = new Quaternion();
    const s = new Vector3();
    m.decompose(t, r, s);
    const back = new Matrix4().compose(t, r, s).toArray();
    if (back.some((v, i) => Math.abs(v - node.matrix[i]) > 1e-6)) continue;
    delete node.matrix;
    if (t.lengthSq() > 0) node.translation = [t.x, t.y, t.z];
    if (r.x || r.y || r.z || r.w !== 1) node.rotation = [r.x, r.y, r.z, r.w];
    if (s.x !== 1 || s.y !== 1 || s.z !== 1) node.scale = [s.x, s.y, s.z];
    n++;
  }
  return n;
}

export function packGLB(buf) {
  const { json, bin } = split(Buffer.from(buf));
  const trs = matrixToTRS(json);
  const { glb, quantized } = quantizeGLB(join(json, bin));
  return { glb, trs, quantized };
}

const self = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === self) {
  const repo = resolve(dirname(self), '..', '..', '..');
  const inp = resolve(process.argv[2] ?? resolve(repo, 'assets/models/drone.glb'));
  const out = resolve(process.argv[3] ?? inp);
  const src = readFileSync(inp);
  const { glb, trs, quantized } = packGLB(src);
  writeFileSync(out, glb);
  console.log(
    `${out}: ${(src.length / 1024).toFixed(1)} → ${(glb.length / 1024).toFixed(1)} КиБ ` +
      `(matrix → TRS: ${trs}, квантовано мешей: ${quantized})`,
  );
}
