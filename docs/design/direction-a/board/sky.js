// Направление А «Эшелон» — процедурное небо над облачным морем (WebGL 1, без библиотек).
// Обычный скрипт (не модуль), чтобы доска открывалась и из файла (file://).
// Тот же алгоритм, что tools/sky.py (numpy): кадры-превью и фолбэк без WebGL — из него.
// Вход: uAlt 0…1 (доля прокрутки страницы = «высота»), uTime (с), uScan (фаза волны лидара),
// uSun (смещение солнца от указателя, ±1), uRes. Выход — цвет неба/облаков в sRGB.
// Разработчику сцены: это эскиз для переноса в src/scene/environment/ (пресет «stratosphere»),
// параметры и палитра — в README.md §2.

const VERT = `
attribute vec2 aPos;
void main(){ gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 uRes;
uniform float uTime, uAlt, uScan, uGrid;
uniform vec2 uSun;

const vec3 ZEN0 = vec3(0.1725, 0.3647, 0.7216); // #2C5DB8
const vec3 ZEN1 = vec3(0.0941, 0.2353, 0.5490); // #183C8C
const vec3 MID0 = vec3(0.4784, 0.6431, 0.8706); // #7AA4DE
const vec3 MID1 = vec3(0.3098, 0.4980, 0.7961); // #4F7FCB
const vec3 HAZE0 = vec3(0.9176, 0.9451, 0.9725); // #EAF1F8
const vec3 HAZE1 = vec3(0.8275, 0.8824, 0.9490); // #D3E1F2
const vec3 CLOUD = vec3(0.9843, 0.9882, 0.9961); // #FBFCFE
const vec3 SHADE = vec3(0.6627, 0.7333, 0.8275); // #A9BBD3
const vec3 GAP = vec3(0.4863, 0.5961, 0.7608);   // #7C98C2
const vec3 SUNC = vec3(1.0, 0.9451, 0.8392);     // #FFF1D6
const vec3 GRID = vec3(0.1725, 0.3647, 0.7216);  // #2C5DB8

float hash(vec2 p){ return fract(sin(p.x * 127.1 + p.y * 311.7) * 43758.5453); }
float vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}
float fbm6(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 6; i++){ v += a * vnoise(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float fbm4(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++){ v += a * vnoise(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float fbm3(vec2 p){ float v = 0.0, a = 0.5; for (int i = 0; i < 3; i++){ v += a * vnoise(p); p = mat2(1.6, -1.2, 1.2, 1.6) * p + vec2(17.0, 9.0); a *= 0.5; } return v; }
float dens(vec2 q){ const float sc = 0.38; return fbm6(q * sc) + 0.12 * fbm3(q * sc * 4.0 + 3.0); }

void main(){
  float alt = clamp(uAlt, 0.0, 1.0);
  float camH = mix(1.0, 3.2, alt);
  float pitch = radians(mix(3.2, 11.0, alt));
  const float tv = 0.3443; // tan(19°): вертикальное поле зрения 38°
  vec2 uv = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec3 d = normalize(vec3(uv.x * tv * uRes.x / uRes.y, uv.y * tv, -1.0));
  float cp = cos(pitch), sp = sin(pitch);
  d = normalize(vec3(d.x, d.y * cp - d.z * sp, d.y * sp + d.z * cp));
  float az = radians(-32.0 + uSun.x * 3.0), el = radians(24.0 + uSun.y * 2.0);
  vec3 sun = vec3(sin(az) * cos(el), sin(el), -cos(az) * cos(el));
  float mu = clamp(dot(d, sun), -1.0, 1.0);

  vec3 zen = mix(ZEN0, ZEN1, alt), mid = mix(MID0, MID1, alt), haze = mix(HAZE0, HAZE1, alt);
  float e = clamp(d.y, 0.0, 1.0);
  vec3 sky = mix(mix(haze, mid, 1.0 - exp(-e * 14.0)), zen, 1.0 - exp(-e * 4.2));
  float m = max(mu, 0.0);
  sky += SUNC * (0.30 * pow(m, 8.0) + 0.9 * pow(m, 260.0)) * (1.0 - 0.5 * alt);

  // перистые
  if (d.y > 0.02){
    float hc = 6.0 / d.y; vec2 c = d.xz * hc;
    float cir = fbm4(vec2(c.x * 0.05 + 0.6 * sin(c.y * 0.04) + uTime * 0.004, c.y * 0.22));
    float a = smoothstep(0.6, 0.9, cir) * exp(-hc * 0.012) * mix(0.35, 0.2, alt);
    sky = mix(sky, vec3(1.0), a * 0.9);
  }

  vec3 col = sky;
  if (d.y < -0.002){
    float dist = camH / -d.y;
    vec2 p = d.xz * dist; p.y -= uTime * 0.06; // ветер: море «течёт» к зрителю = ощущение полёта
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
    // лидар: точки в узлах сетки, волна скана бежит от камеры к горизонту (uScan 0…1)
    const float S = 0.42;
    float fp = dist * 2.0 * tv / uRes.y * 1.5;
    vec2 g = abs(fract(p / S + 0.5) - 0.5) * S;
    float rd = max(0.016, fp * 0.6);
    float dotA = 1.0 - smoothstep(rd, rd + fp * 1.2, length(g));
    float scanD = mix(2.0, 14.0, uScan);
    float ds = dist - scanD;
    float scan = exp(-ds * ds / 1.2);
    float ga = dotA * exp(-dist * 0.09) * (0.10 + 0.60 * scan) * (1.0 - smoothstep(0.0, 0.3, alt)) * uGrid;
    col = mix(sea, GRID, ga);
  }
  col = mix(col, haze * 1.01, exp(-abs(d.y) * 60.0) * 0.85); // дымка у горизонта
  col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;             // зерно против полос
  gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function mountSky(canvas, opts = {}) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: false, preserveDrawingBuffer: false });
  if (!gl) return null;
  const sh = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { console.warn(gl.getShaderInfoLog(s)); return null; }
    return s;
  };
  const vs = sh(gl.VERTEX_SHADER, VERT), fs = sh(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return null;
  const pr = gl.createProgram(); gl.attachShader(pr, vs); gl.attachShader(pr, fs); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
  gl.useProgram(pr);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'aPos'); gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = (n) => gl.getUniformLocation(pr, n);
  const u = { res: U('uRes'), time: U('uTime'), alt: U('uAlt'), scan: U('uScan'), sun: U('uSun'), grid: U('uGrid') };
  const state = { alt: opts.alt ?? 0, scan: 0.35, sunX: 0, sunY: 0, grid: opts.grid ?? 1, time: 0 };
  // Облака мягкие: рисуем в 0,6 от размера и растягиваем — вдвое дешевле, на глаз без потерь.
  const scale = opts.scale ?? 0.6;
  function resize() {
    const w = Math.max(2, Math.round(canvas.clientWidth * scale)), h = Math.max(2, Math.round(canvas.clientHeight * scale));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }
  function draw() {
    resize();
    gl.uniform2f(u.res, canvas.width, canvas.height);
    gl.uniform1f(u.time, state.time); gl.uniform1f(u.alt, state.alt); gl.uniform1f(u.scan, state.scan);
    gl.uniform2f(u.sun, state.sunX, state.sunY); gl.uniform1f(u.grid, state.grid);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  draw();
  canvas.classList.add('is-live');
  return { state, draw };
}

window.EshelonSky = { mountSky };
