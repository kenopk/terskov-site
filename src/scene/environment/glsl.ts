/**
 * Шейдеры фона. Формулы — копия эталона sky-model.ts / terrain-model.ts
 * (меняете здесь — меняйте там, тесты в node проверяют эталон).
 * Выход — сразу цвет дисплея (sRGB): рендерер фона без тональной кривой.
 * Возможности пресета включаются #define (FEAT_*), выключенное не компилируется.
 */

export const COMMON = /* glsl */ `
#define PI 3.14159265
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
const mat2 OCT = mat2(0.8, 0.6, -0.6, 0.8);
// Октавы облаков: 5 по умолчанию, слабые машины — 3 (src/scene/perf.ts).
#ifndef CLOUD_OCT
#define CLOUD_OCT 5
#endif
float fbm5(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  for (int i = 0; i < CLOUD_OCT; i++) {
    s += a * vnoise(p);
    p = OCT * p * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  return s;
}
vec3 acesTone(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
vec3 encodeSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}
vec3 decodeSrgb(vec3 c) {
  return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c));
}
vec3 screenB(vec3 a, vec3 b) { return 1.0 - (1.0 - a) * (1.0 - clamp(b, 0.0, 1.0)); }
`;

/** Uniform-ы неба: имена совпадают с полями SkyUniforms (с префиксом u). */
export const SKY = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uSunV;
#ifdef SUN_DISC_UNIFORM
uniform float uSunDisc;
#endif
uniform vec3 uSunG;
uniform vec3 uColR;
uniform float uColM;
uniform vec3 uExt;
uniform vec3 uColRg;
uniform float uColMg;
uniform vec3 uExtG;
uniform float uMuH;
uniform float uAltKm;
uniform float uPlanetKm;
uniform float uExposure;
uniform vec3 uNight;
uniform vec3 uAlbedo;
uniform vec4 uCloud;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uGround;
uniform float uGradMix;
uniform float uStars;
uniform vec3 uLimb;
uniform float uLimbGlow;
uniform vec3 uGridColor;
uniform float uGridOpacity;
uniform float uGridSize;
uniform float uCamH;
uniform vec3 uAccent;
uniform float uPulse;
uniform float uRays;
uniform vec3 uRaysColor;
uniform vec3 uTint;
uniform float uTime;
uniform float uTravel;
uniform vec4 uTextRect;
uniform vec2 uTextMask;

float airmass(float x) {
  x = clamp(x, 0.0, 1.0);
  float deg = degrees(acos(x));
  return 1.0 / (x + 0.50572 * pow(96.07995 - deg, -1.6364));
}
float phaseR(float c) { return 0.0596831 * (1.0 + c * c); }
float phaseM(float c) {
  const float g = 0.76;
  float g2 = g * g;
  return 0.1193662 * (1.0 - g2) * (1.0 + c * c) / ((2.0 + g2) * pow(1.0 + g2 - 2.0 * g * c, 1.5));
}
float sphereHit(float dirY, float R, float h, float hs) {
  float b = (R + h) * dirY;
  float c = (h - hs) * (2.0 * R + h + hs);
  float disc = b * b - c;
  if (b > 0.0 || disc < 0.0) return -1.0;
  return -b - sqrt(disc);
}

vec3 physicalRadiance(vec3 dir, bool plain) {
  float c = dot(dir, uSunDir);
  float pr = phaseR(c);
  float pm = phaseM(c);
  float R = uPlanetKm;
  float h = uAltKm;
  float x = (dir.y - uMuH) / (1.0 - uMuH);
  float m = airmass(max(x, 0.0));
  vec3 one = exp(-uExt * m);
  vec3 sky = uSunV * (uColR * pr + uColM * pm) * (1.0 - one) / uExt;
#if defined(SUN_DISC_UNIFORM)
  // Диск солнца на экране фона рисует холст дрона в полном разрешении (v10,
  // sun-sprite.ts → SunDiscLayer); купол — только пока тот не может (uSunDisc = 1):
  // в проходе 0,35 диск выходит «восьмиугольником» (review-2 №2).
  sky += uSunV * smoothstep(${Math.cos(0.012).toFixed(7)}, ${Math.cos(0.007).toFixed(7)}, c) * 40.0 * uSunDisc;
#elif !defined(NO_SUN_DISK)
  sky += uSunV * smoothstep(${Math.cos(0.012).toFixed(7)}, ${Math.cos(0.007).toFixed(7)}, c) * 40.0;
#endif
  sky += uNight * (0.6 + 0.4 * (1.0 - clamp(x, 0.0, 1.0)));
  float t = sphereHit(dir.y, R, h, 0.0);
  if (t < 0.0) return sky;
  vec3 albedo = uAlbedo;
  float tPath = t;
#ifdef FEAT_CLOUDS
  if (!plain && uCloud.x > 0.0) {
    float tc = sphereHit(dir.y, R, h, uCloud.z);
    if (tc > 0.0) {
      vec2 q = dir.xz * tc / uCloud.w + uTime * vec2(0.004, 0.0015);
      float d = fbm5(q);
      float th = 1.0 - uCloud.x;
      float alpha = smoothstep(th - 0.08, th + 0.12, d);
#ifdef CLOUD_FLAT
      // Без второго прохода шума: тень по плотности (слабые машины).
      float shade = clamp(1.05 - (d - th) * 1.6, 0.45, 1.1);
#else
      float d2 = fbm5(q + uSunDir.xz * 0.08);
      float shade = clamp(0.62 + (d - d2) * 5.0, 0.3, 1.2);
#endif
      float ca = 0.9 * uCloud.y * shade;
      albedo = mix(albedo, vec3(ca, ca, ca * 1.02), alpha);
      tPath = t + (tc - t) * alpha;
    }
  }
#endif
  vec3 n = normalize(vec3(dir.x * t, R + h + dir.y * t, dir.z * t));
  float cosS = max(dot(n, uSunDir), 0.0);
  float s = min(tPath / max(h, 0.05), 40.0);
  vec3 oneG = exp(-uExtG * s);
  vec3 surf = albedo * uSunG * cosS / PI;
  vec3 gnd = surf * oneG + uSunG * (uColRg * pr + uColMg * pm) * (1.0 - oneG) / max(uExtG, vec3(1e-6));
  gnd += uNight * 0.3;
  return mix(gnd, sky, smoothstep(-0.0026, 0.0026, dir.y - uMuH));
}

vec3 gradientRadiance(vec3 dir) {
  float x = (dir.y - uMuH) / (1.0 - uMuH);
  if (x >= 0.0) return mix(uHorizon, uZenith, pow(clamp(x, 0.0, 1.0), 0.55));
  return mix(uHorizon, uGround, smoothstep(0.0, 0.12, -x));
}

/** Базовый цвет неба на дисплее, без наложений (туман рельефа, фолбэк). */
vec3 skyBase(vec3 dir, bool plain) {
  vec3 grad = encodeSrgb(gradientRadiance(dir));
#ifdef FEAT_PHYSICAL
  vec3 phys = encodeSrgb(acesTone(physicalRadiance(dir, plain) * uExposure));
  return mix(phys, grad, uGradMix) * uTint;
#else
  return grad * uTint;
#endif
}

float starField(vec3 dir) {
  vec2 uv = vec2(atan(dir.x, -dir.z), asin(clamp(dir.y, -1.0, 1.0))) * 57.3 * 3.0;
  vec2 cell = floor(uv);
  float h = hash12(cell);
  if (h < 0.983) return 0.0;
  float jx = hash12(cell + vec2(17.1, 3.7));
  float jy = hash12(cell + vec2(5.3, 41.9));
  vec2 d = fract(uv) - (0.2 + 0.6 * vec2(jx, jy));
  float tw = 0.7 + 0.3 * sin(uTime * (1.0 + 3.0 * jx) + h * 40.0);
  return smoothstep(0.32, 0.0, length(d)) * (h - 0.983) * 59.0 * tw;
}

float gridLine(float coord, float fw, float widthPx) {
  float d = abs(fract(coord - 0.5) - 0.5);
  float hw = 0.5 * widthPx * fw;
  return (1.0 - smoothstep(hw, hw + fw, d)) * (1.0 - smoothstep(0.08, 0.25, fw));
}

/** Полный цвет неба с наложениями: кромка, лучи, звёзды, сетка. */
vec3 shadeSky(vec3 dir) {
  vec3 col = skyBase(dir, false);
  // Под текстом (имя, data-env-text) — без звёзд, лучи слабее (контраст имени, дизайнер Б).
  // Маска мягкая: расстояние до прямоугольника имени со скруглением и растушёвкой
  // на высоту строки (было ±6 px буфера — на экране читалась резкая прямоугольная
  // граница, лучи обрывались по ней; замечание владельца 21.12).
  vec2 fc = gl_FragCoord.xy;
  vec2 tHalf = max(0.5 * (uTextRect.zw - uTextRect.xy), vec2(0.0));
  vec2 tQ = abs(fc - 0.5 * (uTextRect.xy + uTextRect.zw)) - tHalf;
  float tDist = length(max(tQ, vec2(0.0))) + min(max(tQ.x, tQ.y), 0.0);
  float tFeather = max(8.0, 0.5 * min(tHalf.x, tHalf.y));
  float inText = 1.0 - smoothstep(-0.5 * tFeather, tFeather, tDist);
  float x = (dir.y - uMuH) / (1.0 - uMuH);
#ifdef FEAT_LIMB
  float ax = abs(dir.y - uMuH);
  col = screenB(col, uLimb * uLimbGlow * (exp(-ax / 0.0035) + 0.35 * exp(-ax / 0.03)));
#endif
#ifdef FEAT_RAYS
  float cs = dot(dir, uSunDir);
  if (uRays > 0.0 && cs > 0.0 && x > -0.02) {
    vec3 b1 = abs(uSunDir.y) < 0.99 ? normalize(cross(uSunDir, vec3(0.0, 1.0, 0.0))) : vec3(1.0, 0.0, 0.0);
    vec3 b2 = cross(uSunDir, b1);
    float ang = atan(dot(dir, b2), dot(dir, b1));
    float n = vnoise(vec2(cos(ang) * 7.0 + uTime * 0.03, sin(ang) * 7.0 - uTime * 0.02));
    float beams = n * n * n * pow(cs, 6.0) * smoothstep(-0.02, 0.04, x);
    col = screenB(col, uRaysColor * beams * uRays * mix(1.0, uTextMask.y, inText));
  }
#endif
#ifdef FEAT_STARS
  if (uStars > 0.0 && x > 0.0) {
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float st = starField(dir) * uStars * (1.0 - smoothstep(0.04, 0.3, lum)) * mix(1.0, uTextMask.x, inText);
    col += vec3(st, st, st * 1.05);
  }
#endif
#ifdef FEAT_GRID
  // Координаты считаются для всех пикселей (fwidth вне ветвлений), маска — по dir.y.
  float ny = max(-dir.y, 1e-3);
  float t = uCamH / ny;
  vec2 p = vec2(dir.x * t, dir.z * t - uTravel);
  vec2 g1 = p / uGridSize;
  vec2 g5 = g1 / 5.0;
  vec2 fw1 = min(fwidth(g1), vec2(2.0));
  vec2 fw5 = min(fwidth(g5), vec2(2.0));
  float minor = max(gridLine(g1.x, fw1.x, 1.0), gridLine(g1.y, fw1.y, 1.0));
  float major = max(gridLine(g5.x, fw5.x, 1.6), gridLine(g5.y, fw5.y, 1.6));
  float fade = exp(-t / (uGridSize * 35.0));
  float band = fract(p.y / (uGridSize * 24.0) + uTime * 0.045);
  float pulse = uPulse * exp(-abs(band - 0.5) * 30.0);
  float a = clamp((0.55 * minor + major) * fade * uGridOpacity * (1.0 + 2.0 * pulse), 0.0, 1.0);
  a *= step(1e-4, -dir.y);
  col = mix(col, mix(encodeSrgb(uGridColor), encodeSrgb(uAccent), clamp(pulse * 1.5, 0.0, 1.0)), a);
#endif
  return clamp(col, 0.0, 1.0);
}
`;

/** Купол неба: сфера вокруг камеры, направление пикселя — из вершины. */
export const DOME_VERT = /* glsl */ `
uniform mat3 uViewToWorld;
varying vec3 vDir;
void main() {
  vDir = uViewToWorld * position;
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}
`;

export const DOME_FRAG = /* glsl */ `
${COMMON}
${SKY}
uniform float uEnvGain;
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
#ifdef ENV_LINEAR
  // Для отражений дрона (PMREM): линейный свет без наложений и сетки.
  gl_FragColor = vec4(decodeSrgb(skyBase(dir, true)) * uEnvGain, 1.0);
#else
  gl_FragColor = vec4(shadeSky(dir), 1.0);
#endif
}
`;

/** Рельеф: высоты в вершинном шейдере (тот же шум), сетка вершин гуще у камеры. */
export const TERRAIN_HEIGHT = /* glsl */ `
float terrainH(vec2 p) {
  vec2 q = p * 0.055;
  float r = 0.0;
  float a = 0.5;
  for (int i = 0; i < 5; i++) {
    float n = vnoise(q);
    float k = 1.0 - abs(2.0 * n - 1.0);
    r += a * k * k;
    q = OCT * q * 2.03 + vec2(1.7, 9.2);
    a *= 0.5;
  }
  float big = vnoise(p * 0.012 + vec2(3.1, -1.7));
  float valley = smoothstep(2.0, 16.0, abs(p.x));
  return pow(r, 1.7) * (7.0 + 15.0 * big) * (0.1 + 0.9 * valley) - 0.6;
}
`;

export const TERRAIN_VERT = /* glsl */ `
${COMMON}
${TERRAIN_HEIGHT}
uniform float uTravel;
varying vec3 vWorld;
varying vec3 vNormal2;
void main() {
  vec3 p = position;
  vec2 s = vec2(p.x, p.z - uTravel);
  float h = terrainH(s);
  const float e = 0.18;
  float hx = terrainH(s + vec2(e, 0.0)) - terrainH(s - vec2(e, 0.0));
  float hz = terrainH(s + vec2(0.0, e)) - terrainH(s - vec2(0.0, e));
  vNormal2 = normalize(vec3(-hx, 2.0 * e, -hz));
  p.y = h;
  vWorld = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}
`;

export const TERRAIN_FRAG = /* glsl */ `
${COMMON}
${SKY}
uniform vec3 uCamPos;
uniform vec3 uMoonDir;
uniform float uMoon;
uniform float uFog;
uniform vec3 uLineColor;
uniform float uLineOpacity;
uniform float uLineSpacing;
uniform float uTerrainGrid;
varying vec3 vWorld;
varying vec3 vNormal2;
void main() {
  vec3 n = normalize(vNormal2);
  vec3 toP = vWorld - uCamPos;
  float dist = length(toP);
  vec3 dir = toP / dist;
  vec3 alb = vec3(0.045, 0.055, 0.07);
  vec3 amb = uHorizon * 0.55 + uNight * 30.0;
  vec3 lit = uSunG * max(dot(n, uSunDir), 0.0) / PI
    + vec3(0.55, 0.66, 0.9) * 0.35 * uMoon * max(dot(n, uMoonDir), 0.0)
    + amb * (0.5 + 0.5 * n.y);
  vec3 col = encodeSrgb(acesTone(alb * lit * uExposure));
  float f = 1.0 - exp(-dist * uFog);
  col = mix(col, skyBase(dir, true), f);
  // Изолинии
  float c = (vWorld.y + 0.6) / uLineSpacing;
  float fw = fwidth(c);
  float d = abs(fract(c - 0.5) - 0.5);
  float line = 1.0 - smoothstep(0.0, fw * 1.2 + 0.02, d);
  float c4 = c / 4.0;
  float d4 = abs(fract(c4 - 0.5) - 0.5);
  float line4 = 1.0 - smoothstep(0.0, fwidth(c4) * 1.5 + 0.006, d4);
  float fade = exp(-dist / 45.0) * (1.0 - 0.7 * f) * (1.0 - smoothstep(0.6, 1.4, fw));
  float wave = fract(dist / 30.0 - uTime * 0.12);
  float pulse = uPulse * exp(-abs(wave - 0.5) * 24.0);
  float glow = uLineOpacity * (0.45 * line + line4) * fade * (1.0 + 1.5 * pulse);
  vec3 lc = mix(encodeSrgb(uLineColor), encodeSrgb(uAccent), clamp(pulse * 1.3, 0.0, 1.0));
  col = screenB(col, lc * glow);
  // Сетка по плоскости xz
  vec2 g = vec2(vWorld.x, vWorld.z - uTravel) / uGridSize;
  vec2 gw = fwidth(g);
  float gridA = max(gridLine(g.x, gw.x, 1.0), gridLine(g.y, gw.y, 1.0));
  col = screenB(col, encodeSrgb(uGridColor) * gridA * uTerrainGrid * exp(-dist / 30.0));
  gl_FragColor = vec4(clamp(col * uTint, 0.0, 1.0), 1.0);
}
`;

/** Частицы: пыль в воздухе над рельефом, медленный дрейф навстречу полёту. */
export const PARTICLE_VERT = /* glsl */ `
uniform float uTime;
uniform float uTravel;
uniform float uSize;
attribute float aSeed;
varying float vAlpha;
void main() {
  vec3 p = position;
  p.z = mod(p.z + uTravel * 0.85 + 34.0, 36.0) - 34.0;
  p.y += sin(uTime * 0.3 + aSeed * 6.28) * 0.15;
  p.x += cos(uTime * 0.21 + aSeed * 9.1) * 0.12;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aSeed) / max(-mv.z, 0.5);
  float tw = 0.55 + 0.45 * sin(uTime * (0.8 + aSeed * 2.0) + aSeed * 30.0);
  vAlpha = tw * smoothstep(-34.0, -22.0, p.z) * smoothstep(1.5, -1.0, p.z);
}
`;

export const PARTICLE_FRAG = /* glsl */ `
uniform vec3 uColor;
uniform float uAmount;
varying float vAlpha;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float a = smoothstep(0.5, 0.0, length(c));
  gl_FragColor = vec4(uColor * a * a * vAlpha * uAmount, 1.0);
}
`;

/** Полноэкранный треугольник/квад для экранных шейдеров (пресет flow). */
export const SCREEN_VERT = /* glsl */ `
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

/**
 * Пресет flow — порт BG_FRAG дизайнера Б (docs/design/direction-b/board/board.js).
 * Изменения: цвета и параметры — uniform-ы из атмосферы; uTint; без uBoot-
 * прочерчивания (его делает страница прелоадером) — uBoot оставлен = 1.
 * Координаты — CSS-пиксели от левого верхнего угла.
 */
export const FLOW_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uDpr;
uniform float uTime, uVel, uLines, uStars, uBoot, uDawn, uHorizonY, uSunX;
uniform vec3 uDrone;
uniform vec4 uText;
uniform vec4 uPlate;
uniform vec3 uInk, uDusk, uEarth, uGlow, uFlow, uDawnCol, uTint;

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rectMask(vec2 p, vec4 r, float soft){
  vec2 a = smoothstep(r.xy - soft, r.xy, p) * (1.0 - smoothstep(r.zw, r.zw + soft, p));
  return a.x * a.y;
}
void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;
  float Rb = uRes.x * 2.4;
  vec2 C = vec2(uRes.x * 0.5, uHorizonY + Rb);
  float h = length(p - C) - Rb;
  float t = clamp(h / (uRes.y * 0.62), 0.0, 1.0);
  vec3 sky = mix(uDusk, uInk, pow(t, 0.5));
  float sunFall = exp(-pow((p.x - uSunX) / (uRes.x * 0.45), 2.0));
  sky += vec3(0.32, 0.20, 0.22) * uDawn * exp(-max(h, 0.0) / (uRes.y * 0.18)) * (0.2 + 0.8 * sunFall);
  vec3 earthRim = uEarth * 2.0 + vec3(0.008, 0.004, 0.0);
  vec3 earth = mix(earthRim, uEarth, clamp(-h / 260.0, 0.0, 1.0));
  vec3 col = h > 0.0 ? sky : earth;
  float bootMask = 1.0 - smoothstep(uBoot * uRes.x * 0.62, uBoot * uRes.x * 0.62 + 90.0, abs(p.x - uRes.x * 0.5));
  float core = exp(-abs(h) / 1.8);
  float halo = h > 0.0 ? exp(-h / 46.0) * 0.32 : exp(h / 12.0) * 0.22;
  vec3 glowCol = mix(uGlow, uDawnCol, uDawn * (0.35 + 0.65 * sunFall));
  col += glowCol * (core * 0.85 + halo) * bootMask;
  vec2 sd = (p - vec2(uSunX, uHorizonY - 4.0)) * vec2(1.0, 2.6);
  col += uDawnCol * exp(-length(sd) / 60.0) * uDawn * 0.65 * step(-2.0, h);
  vec2 cell = floor(p / 26.0);
  float rnd = hash12(cell);
  if (rnd > 0.86) {
    vec2 sp = (cell + vec2(hash12(cell + 3.1), hash12(cell + 7.7))) * 26.0;
    float b = smoothstep(1.5, 0.0, length(p - sp)) * pow(hash12(cell + 1.9), 3.0);
    b *= 0.65 + 0.35 * sin(uTime * 1.7 + rnd * 40.0);
    col += vec3(0.85, 0.9, 1.0) * b * uStars * (1.0 - uDawn * 0.85) * smoothstep(20.0, 160.0, h);
  }
  vec2 r = p - uDrone.xy;
  vec2 rs = vec2(r.x * 0.5, r.y);
  float a = uDrone.z;
  float r2 = max(dot(rs, rs), 1.0);
  float warp = 7.0 * sin(p.x * 0.0035 + uTime * 0.15) + 4.0 * sin(p.x * 0.011 - uTime * 0.27 + p.y * 0.002);
  float k = 1.0 - a * a / r2;
  float psi = (rs.y + warp) * k;
  float phi = rs.x * (1.0 + a * a / r2);
  float f = psi / 22.0;
  float idx = floor(f + 0.5);
  float fw = fwidth(f);
  float line = 1.0 - smoothstep(0.0, fw * 1.3, abs(fract(f + 0.5) - 0.5));
  float speed = (0.05 + 1.1 * abs(uVel)) * (0.7 + 0.6 * hash12(vec2(idx, 5.0)));
  float len = 0.10 + 0.55 * abs(uVel);
  float m = fract(phi / 260.0 + uTime * speed + hash12(vec2(idx, 1.0)));
  float comet = m < len ? pow(1.0 - m / len, 2.0) : 0.0;
  float hasComet = step(0.45, hash12(vec2(idx, 11.0)));
  float inten = line * (0.07 + 0.55 * comet * hasComet);
  vec2 q = r / max(uDrone.z * 3.4, 1.0);
  float nearW = exp(-dot(q, q));
  float mask = (0.35 + 0.65 * nearW)
    * smoothstep(40.0, 200.0, p.y)
    * smoothstep(-10.0, 80.0, h)
    * smoothstep(a * 0.9, a * 1.2, sqrt(r2))
    * (1.0 - 0.85 * rectMask(p, uText, 48.0))
    * (1.0 - 0.3 * rectMask(p, uPlate, 2.0));
  col += mix(uFlow, vec3(0.86, 0.9, 1.0), uDawn * 0.5) * inten * mask * uLines;
  col += (hash12(p + fract(uTime) * 91.0) - 0.5) / 255.0 * 1.5;
  gl_FragColor = vec4(col * uTint, 1.0);
}
`;

/**
 * Пресет echelon — порт board/sky.js дизайнера А (docs/design/direction-a/).
 * Изменения: uExposure, uTint; солнце из атмосферы (uSunDir) + смещение
 * указателем (uSun); фаза лидара uScan считается сценой (волна каждые 7 с).
 */
export const ECHELON_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uAlt, uScan, uGrid, uExposure;
uniform vec2 uSun;
uniform vec3 uSunDir, uTint;

const vec3 ZEN0 = vec3(0.1725, 0.3647, 0.7216);
const vec3 ZEN1 = vec3(0.0941, 0.2353, 0.5490);
const vec3 MID0 = vec3(0.4784, 0.6431, 0.8706);
const vec3 MID1 = vec3(0.3098, 0.4980, 0.7961);
const vec3 HAZE0 = vec3(0.9176, 0.9451, 0.9725);
const vec3 HAZE1 = vec3(0.8275, 0.8824, 0.9490);
const vec3 CLOUD = vec3(0.9843, 0.9882, 0.9961);
const vec3 SHADE = vec3(0.6627, 0.7333, 0.8275);
const vec3 GAP = vec3(0.4863, 0.5961, 0.7608);
const vec3 SUNC = vec3(1.0, 0.9451, 0.8392);
const vec3 GRIDC = vec3(0.1725, 0.3647, 0.7216);

float hashA(vec2 p){ return fract(sin(p.x * 127.1 + p.y * 311.7) * 43758.5453); }
float vnoiseA(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hashA(i), hashA(i + vec2(1, 0)), u.x), mix(hashA(i + vec2(0, 1)), hashA(i + vec2(1, 1)), u.x), u.y);
}
float fbm6A(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ v += a * vnoiseA(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float fbm4A(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * vnoiseA(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float fbm3A(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ v += a * vnoiseA(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float dens(vec2 q){ const float sc = 0.38; return fbm6A(q * sc) + 0.12 * fbm3A(q * sc * 4.0 + 3.0); }

void main(){
  float alt = clamp(uAlt, 0.0, 1.0);
  float camH = mix(1.0, 3.2, alt);
  float pitch = radians(mix(3.2, 11.0, alt) + uSun.y * 0.6);
  const float tv = 0.3443;
  vec2 uv = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 d = normalize(vec3(uv.x * tv * uRes.x / uRes.y, uv.y * tv, -1.0));
  float cp = cos(pitch), sp = sin(pitch);
  d = normalize(vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp));
  float yw = radians(uSun.x * 1.0);
  d = vec3(d.x * cos(yw) - d.z * sin(yw), d.y, d.x * sin(yw) + d.z * cos(yw));
  vec3 sun = normalize(uSunDir);
  float mu = clamp(dot(d, sun), -1.0, 1.0);
  vec3 zen = mix(ZEN0, ZEN1, alt), mid = mix(MID0, MID1, alt), haze = mix(HAZE0, HAZE1, alt);
  float e = clamp(d.y, 0.0, 1.0);
  vec3 sky = mix(mix(haze, mid, 1.0 - exp(-e * 14.0)), zen, 1.0 - exp(-e * 4.2));
  float m = max(mu, 0.0);
  sky += SUNC * (0.30 * pow(m, 8.0) + 0.9 * pow(m, 260.0)) * (1.0 - 0.5 * alt);
  if (d.y > 0.02){
    float hc = 6.0 / d.y; vec2 c = d.xz * hc;
    float cir = fbm4A(vec2(c.x * 0.05 + 0.6 * sin(c.y * 0.04) + uTime * 0.004, c.y * 0.22));
    float a = smoothstep(0.6, 0.9, cir) * exp(-hc * 0.012) * mix(0.35, 0.2, alt);
    sky = mix(sky, vec3(1.0), a * 0.9);
  }
  vec3 col = sky;
  if (d.y < -0.002){
    float dist = camH / -d.y;
    vec2 p = d.xz * dist; p.y -= uTime * 0.06;
    float f0 = dens(p); const float eps = 0.05;
    float fx = dens(p + vec2(eps, 0.0)), fz = dens(p + vec2(0.0, eps));
    float cov = mix(0.36, 0.40, alt);
    float h = smoothstep(cov, cov + 0.32, f0);
    float gx = (smoothstep(cov, cov + 0.32, fx) - h) / eps, gz = (smoothstep(cov, cov + 0.32, fz) - h) / eps;
    vec3 n = normalize(vec3(-gx * 0.7, 1.0, -gz * 0.7));
    float lam = clamp(dot(n, sun), 0.0, 1.0);
    float ao = 0.55 + 0.45 * h;
    vec3 lit = mix(SHADE, CLOUD, clamp(0.2 + 0.8 * lam, 0.0, 1.0) * ao);
    vec3 cloud = mix(GAP, lit, pow(h, 0.6)) + SUNC * pow(m, 12.0) * 0.35 * h;
    vec3 sea = mix(cloud, haze, 1.0 - exp(-dist * mix(0.07, 0.04, alt)));
    const float S = 0.42;
    float fp = dist * 2.0 * tv / uRes.y * 1.5;
    vec2 g = abs(fract(p / S + 0.5) - 0.5) * S;
    float rd = max(0.016, fp * 0.6);
    float dotA = 1.0 - smoothstep(rd, rd + fp * 1.2, length(g));
    float scanD = mix(2.0, 14.0, uScan);
    float ds = dist - scanD;
    float scan = exp(-ds * ds / 1.2);
    float ga = dotA * exp(-dist * 0.09) * (0.10 + 0.60 * scan) * (1.0 - smoothstep(0.0, 0.3, alt)) * uGrid;
    col = mix(sea, GRIDC, ga);
  }
  col = mix(col, haze * 1.01, exp(-abs(d.y) * 60.0) * 0.85);
  col += (hashA(gl_FragCoord.xy) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(col * uExposure * uTint, 0.0, 1.0), 1.0);
}
`;
