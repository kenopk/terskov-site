/**
 * Общая палитра PBR-материалов для временных 3D-витрин проектов
 * (группы 3D-5А и 3D-5Б). Без текстур: только цвет, шероховатость,
 * металличность, лак, эмиссия. Имена материалов — общие для всех GLB,
 * сцена может узнавать их по имени (например, `led_*` и `screen_glow*` —
 * светящиеся, `glass_*` — прозрачные, `fx_*` — материалы эффектов).
 *
 *   import { mat } from './lib/materials.mjs';
 *   mat('pcb_mask_navy')   // один и тот же объект на каждый вызов
 *
 * Цвета подобраны к палитре сайта (#EEF1F3 / #15203A / #CC1F5A).
 */
import { Color, MeshPhysicalMaterial, MeshStandardMaterial } from 'three';

/** p — physical (лак/clearcoat), e — эмиссия [цвет, сила], o — прозрачность. */
const DEF = {
  // Паяльная маска: лак поверх, слегка шероховатая.
  pcb_mask_navy: { c: '#17213B', r: 0.42, m: 0, p: { cc: 0.6, ccr: 0.3 } },
  pcb_mask_graphite: { c: '#1B1E24', r: 0.42, m: 0, p: { cc: 0.6, ccr: 0.3 } },
  pcb_mask_white: { c: '#E6E9EC', r: 0.42, m: 0, p: { cc: 0.6, ccr: 0.3 } },
  pcb_mask_wine: { c: '#4A0F22', r: 0.42, m: 0, p: { cc: 0.6, ccr: 0.3 } },
  // Дорожки под маской — чуть светлее маски (медь просвечивает).
  pcb_trace_navy: { c: '#2A3D6E', r: 0.36, m: 0, p: { cc: 0.7, ccr: 0.25 } },
  pcb_trace_graphite: { c: '#2C313A', r: 0.36, m: 0, p: { cc: 0.7, ccr: 0.25 } },
  pcb_trace_white: { c: '#D3D8DD', r: 0.36, m: 0, p: { cc: 0.7, ccr: 0.25 } },
  pcb_trace_wine: { c: '#7C2140', r: 0.36, m: 0, p: { cc: 0.7, ccr: 0.25 } },
  fr4_edge: { c: '#7A6E50', r: 0.7, m: 0 },
  pad_enig: { c: '#E2B45E', r: 0.25, m: 1 },
  solder_tin: { c: '#D6DADE', r: 0.18, m: 1 },
  copper_bare: { c: '#C97B4B', r: 0.3, m: 1 },
  silk_white: { c: '#F1F3F5', r: 0.75, m: 0 },
  ic_epoxy: { c: '#151619', r: 0.55, m: 0 },
  ic_mark: { c: '#2A2D33', r: 0.8, m: 0 },
  metal_steel: { c: '#C4C9CF', r: 0.24, m: 1 },
  metal_dark: { c: '#4B5058', r: 0.35, m: 0.85 },
  plastic_black: { c: '#1C1D21', r: 0.5, m: 0 },
  plastic_graphite: { c: '#2F343C', r: 0.45, m: 0 },
  plastic_white: { c: '#EEF1F3', r: 0.4, m: 0, p: { cc: 0.3, ccr: 0.4 } },
  plastic_ivory: { c: '#E4DCC8', r: 0.55, m: 0 },
  plastic_accent: { c: '#CC1F5A', r: 0.36, m: 0, p: { cc: 0.4, ccr: 0.3 } },
  ceramic_mlcc: { c: '#B79E78', r: 0.6, m: 0 },
  sensor_face: { c: '#0C0F14', r: 0.2, m: 0.1, p: { cc: 1, ccr: 0.08 } },
  screen_black: { c: '#05070A', r: 0.06, m: 0.3 },
  glass_smoke: { c: '#1A2230', r: 0.05, m: 0.1, o: 0.35 },
  glass_clear: { c: '#DCE6F0', r: 0.04, m: 0, o: 0.18 },
  // Интерфейс на экране (слабое свечение панели).
  screen_panel: { c: '#141B27', r: 0.4, m: 0, e: ['#16243C', 1] },
  screen_bar: { c: '#223047', r: 0.4, m: 0, e: ['#22375A', 1] },
  // Светящиеся (KHR_materials_emissive_strength ≤ 4).
  led_accent: { c: '#FF4F86', r: 0.2, m: 0, e: ['#FF2D6A', 3] },
  led_cyan: { c: '#7FE0FF', r: 0.2, m: 0, e: ['#38C8FF', 3] },
  led_white: { c: '#F4F8FF', r: 0.2, m: 0, e: ['#E6F2FF', 2.5] },
  screen_glow: { c: '#9FE3FF', r: 0.3, m: 0, e: ['#7FD8FF', 2] },
  screen_glow_accent: { c: '#FF7AA2', r: 0.3, m: 0, e: ['#FF3F7A', 2] },
  screen_glow_dim: { c: '#3A5A7A', r: 0.3, m: 0, e: ['#4F86B8', 1.2] },
  // Эффекты (поле, сканирование) — сцена может управлять прозрачностью.
  fx_field: { c: '#7FD8FF', r: 0.3, m: 0, e: ['#5CCBFF', 2.5], o: 0.55 },
  fx_scan: { c: '#FF7AA2', r: 0.3, m: 0, e: ['#FF3F7A', 2.5], o: 0.7 },
  // Провода.
  wire_red: { c: '#C8243F', r: 0.45, m: 0 },
  wire_black: { c: '#1E1F23', r: 0.45, m: 0 },
  wire_white: { c: '#E8EBEE', r: 0.45, m: 0 },
  wire_blue: { c: '#2F6FD6', r: 0.45, m: 0 },
  wire_yellow: { c: '#E7B92F', r: 0.45, m: 0 },
  wire_green: { c: '#2FA866', r: 0.45, m: 0 },
};

const cache = new Map();

export function mat(name) {
  if (cache.has(name)) return cache.get(name);
  const d = DEF[name];
  if (!d) throw new Error(`materials: нет материала «${name}»`);
  const params = { name, color: new Color(d.c), roughness: d.r, metalness: d.m };
  if (d.e) {
    params.emissive = new Color(d.e[0]);
    params.emissiveIntensity = d.e[1];
  }
  if (d.o !== undefined) {
    params.transparent = true;
    params.opacity = d.o;
    params.depthWrite = false;
  }
  let m;
  if (d.p) {
    m = new MeshPhysicalMaterial({ ...params, clearcoat: d.p.cc, clearcoatRoughness: d.p.ccr });
  } else {
    m = new MeshStandardMaterial(params);
  }
  cache.set(name, m);
  return m;
}

export const MATERIAL_NAMES = Object.keys(DEF);
/** Маска → материал дорожек того же оттенка. */
export const traceFor = (mask) => mask.replace('pcb_mask_', 'pcb_trace_');
