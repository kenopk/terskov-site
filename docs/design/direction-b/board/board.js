// Направление Б «Обтекание»: живая доска концепта.
// Фон (небо, горизонт, звёзды, линии потока) — один фрагментный шейдер; дрон — процедурная заглушка.
// Это эскиз для разработчика сцены, а не код сайта: числа и формулы — те же, что в README.
import * as THREE from './vendor/three.module.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);
const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const reducedSystem = matchMedia('(prefers-reduced-motion: reduce)').matches;
let reduced = reducedSystem;

/* ---------- Масштаб артбордов под ширину колонки ---------- */
function fitFrames() {
  for (const frame of $$('.frame')) {
    const w = +frame.dataset.w, h = +frame.dataset.h;
    const avail = w > 500 ? frame.parentElement.clientWidth : w;
    const s = Math.min(1, avail / w);
    frame.style.width = `${w * s}px`;
    frame.style.height = `${h * s}px`;
    frame.firstElementChild.style.transform = `scale(${s})`;
  }
}
addEventListener('resize', fitFrames);
fitFrames();

/* ---------- Разбивка заголовков на буквы (для «ветра» и «холодного старта») ---------- */
for (const el of $$('[data-split]')) {
  if (!el.hasAttribute('aria-label')) el.setAttribute('aria-label', el.textContent.trim());
  let i = 0;
  const targets = el.querySelector('.line') ? $$('.line', el) : [el];
  for (const t of targets) {
    const text = t.textContent;
    t.textContent = '';
    for (const c of text) {
      const s = document.createElement('span');
      s.className = 'ch';
      s.setAttribute('aria-hidden', 'true');
      s.style.setProperty('--i', i++);
      s.textContent = c === ' ' ? '\u00a0' : c;
      t.append(s);
    }
  }
}

/* ---------- Шейдер фона ---------- */
const BG_VERT = /* glsl */ `void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BG_FRAG = /* glsl */ `
precision highp float;
uniform vec2 uRes;      // размер артборда в CSS-пикселях
uniform float uDpr;
uniform float uTime, uVel, uLines, uStars, uBoot, uDawn, uHorizonY, uSunX;
uniform vec3 uDrone;    // центр дрона (px, от левого верхнего угла) и радиус «тела» для обтекания
uniform vec4 uText;     // прямоугольник текста героя: линии под ним гасим (контраст)
uniform vec4 uPlate;    // прямоугольник стеклянной плашки: линии под ней приглушаем

const vec3 INK   = vec3(0.039, 0.078, 0.149);  // #0A1426
const vec3 DUSK  = vec3(0.106, 0.173, 0.290);  // #1B2C4A
const vec3 EARTH = vec3(0.027, 0.059, 0.118);  // #070F1E
const vec3 EARTH_RIM = vec3(0.063, 0.122, 0.220);
const vec3 GLOW  = vec3(0.624, 0.847, 1.0);    // #9FD8FF
const vec3 FLOW  = vec3(0.561, 0.827, 1.0);    // #8FD3FF
const vec3 DAWN  = vec3(1.0, 0.788, 0.639);    // #FFC9A3
const vec3 DAWN_LOW = vec3(0.32, 0.20, 0.22);  // тёплая подсветка неба у горизонта

float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rectMask(vec2 p, vec4 r, float soft){
  vec2 a = smoothstep(r.xy - soft, r.xy, p) * (1.0 - smoothstep(r.zw, r.zw + soft, p));
  return a.x * a.y;
}

void main(){
  vec2 p = vec2(gl_FragCoord.x, uRes.y * uDpr - gl_FragCoord.y) / uDpr;

  // Горизонт = край Земли: окружность большого радиуса, центр под экраном.
  float Rb = uRes.x * 2.4;
  vec2 C = vec2(uRes.x * 0.5, uHorizonY + Rb);
  float h = length(p - C) - Rb;                       // >0 небо, <0 Земля (px)

  float t = clamp(h / (uRes.y * 0.62), 0.0, 1.0);
  vec3 sky = mix(DUSK, INK, pow(t, 0.5));
  float sunFall = exp(-pow((p.x - uSunX) / (uRes.x * 0.45), 2.0));
  sky += DAWN_LOW * uDawn * exp(-max(h, 0.0) / (uRes.y * 0.18)) * (0.2 + 0.8 * sunFall);
  vec3 earth = mix(EARTH_RIM, EARTH, clamp(-h / 260.0, 0.0, 1.0));
  vec3 col = h > 0.0 ? sky : earth;

  // Свечение атмосферы: тонкое ядро + мягкий ореол. При старте прочерчивается от центра.
  float bootMask = 1.0 - smoothstep(uBoot * uRes.x * 0.62, uBoot * uRes.x * 0.62 + 90.0, abs(p.x - uRes.x * 0.5));
  float core = exp(-abs(h) / 1.8);
  float halo = h > 0.0 ? exp(-h / 46.0) * 0.32 : exp(h / 12.0) * 0.22;   // ореол над и под краем
  vec3 glowCol = mix(GLOW, DAWN, uDawn * (0.35 + 0.65 * sunFall));
  col += glowCol * (core * 0.85 + halo) * bootMask;
  // Солнце у горизонта (только на рассвете)
  vec2 sd = (p - vec2(uSunX, uHorizonY - 4.0)) * vec2(1.0, 2.6);
  col += DAWN * exp(-length(sd) / 60.0) * uDawn * 0.65 * step(-2.0, h);

  // Звёзды: редкая сетка, мерцание; гаснут у горизонта и на рассвете.
  vec2 cell = floor(p / 26.0);
  float rnd = hash12(cell);
  if (rnd > 0.86) {
    vec2 sp = (cell + vec2(hash12(cell + 3.1), hash12(cell + 7.7))) * 26.0;
    float b = smoothstep(1.5, 0.0, length(p - sp)) * pow(hash12(cell + 1.9), 3.0);
    b *= 0.65 + 0.35 * sin(uTime * 1.7 + rnd * 40.0);
    col += vec3(0.85, 0.9, 1.0) * b * uStars * (1.0 - uDawn * 0.85) * smoothstep(20.0, 160.0, h);
  }

  // Линии потока: плоское потенциальное обтекание «растянутого цилиндра» вокруг дрона.
  // Набегающий поток идёт справа налево (дрон летит влево, к зрителю).
  vec2 r = p - uDrone.xy;
  vec2 rs = vec2(r.x * 0.5, r.y);                     // растяжение по X: обтекание шире размаха
  float a = uDrone.z;
  float r2 = max(dot(rs, rs), 1.0);
  float warp = 7.0 * sin(p.x * 0.0035 + uTime * 0.15) + 4.0 * sin(p.x * 0.011 - uTime * 0.27 + p.y * 0.002);
  float k = 1.0 - a * a / r2;
  float psi = (rs.y + warp) * k;                      // функция тока
  float phi = rs.x * (1.0 + a * a / r2);              // потенциал (координата вдоль линии)
  float S = 22.0;
  float f = psi / S;
  float idx = floor(f + 0.5);
  float fw = fwidth(f);
  float line = 1.0 - smoothstep(0.0, fw * 1.3, abs(fract(f + 0.5) - 0.5));
  float speed = (0.05 + 1.1 * abs(uVel)) * (0.7 + 0.6 * hash12(vec2(idx, 5.0)));
  float len = 0.10 + 0.55 * abs(uVel);
  float m = fract(phi / 260.0 + uTime * speed + hash12(vec2(idx, 1.0)));
  float comet = m < len ? pow(1.0 - m / len, 2.0) : 0.0;
  float hasComet = step(0.45, hash12(vec2(idx, 11.0)));
  float inten = line * (0.07 + 0.55 * comet * hasComet);
  vec2 q = r / (uDrone.z * 3.4);
  float near = exp(-dot(q, q));
  float mask = (0.35 + 0.65 * near)
    * smoothstep(40.0, 200.0, p.y)                    // гаснут к верхнему краю (навигация)
    * smoothstep(-10.0, 80.0, h)                      // не заходят на горизонт
    * smoothstep(a * 0.9, a * 1.2, sqrt(r2))          // внутри «тела» пусто
    * (1.0 - 0.85 * rectMask(p, uText, 48.0))
    * (1.0 - 0.3 * rectMask(p, uPlate, 2.0));
  col += mix(FLOW, vec3(0.86, 0.9, 1.0), uDawn * 0.5) * inten * mask * uLines;

  col += (hash12(p + fract(uTime) * 91.0) - 0.5) / 255.0 * 1.5; // дизеринг против полос
  gl_FragColor = vec4(col, 1.0);
}`;

/* ---------- Процедурный VTOL (заглушка) ---------- */
function makeDrone() {
  const g = new THREE.Group();
  const white = new THREE.MeshPhysicalMaterial({ color: 0xf3f5f8, roughness: 0.36, metalness: 0, clearcoat: 0.5, clearcoatRoughness: 0.3 });
  const carbon = new THREE.MeshStandardMaterial({ color: 0x1f2532, roughness: 0.55, metalness: 0.2 });
  const blade = new THREE.MeshStandardMaterial({ color: 0x2a3140, roughness: 0.5 });
  const discMat = () => new THREE.MeshBasicMaterial({ color: 0xcfe0f5, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });

  // Крыло: трапеция с небольшой стреловидностью и поперечным V
  const wingGeo = new THREE.BoxGeometry(2.4, 0.034, 0.3, 24, 1, 1);
  const pos = wingGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), ax = Math.abs(x) / 1.2;
    pos.setZ(i, pos.getZ(i) * (1 - 0.38 * ax) - 0.05 * ax);
    pos.setY(i, pos.getY(i) + 0.04 * ax);
  }
  wingGeo.computeVertexNormals();
  const wing = new THREE.Mesh(wingGeo, white);
  wing.position.set(0, 0.08, 0.05);
  g.add(wing);
  for (const s of [-1, 1]) {
    const wl = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.15), white);
    wl.position.set(s * 1.2, 0.18, -0.02);
    wl.rotation.z = -s * 0.25;
    g.add(wl);
  }
  // Фюзеляж
  const fus = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.9, 8, 20), white);
  fus.rotation.x = Math.PI / 2;
  fus.scale.set(1, 1, 0.85);
  g.add(fus);
  const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), carbon);
  gimbal.position.set(0, -0.08, 0.4);
  g.add(gimbal);

  const lift = [];
  for (const s of [-1, 1]) {
    const boom = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.62, 10), carbon);
    boom.rotation.x = Math.PI / 2;
    boom.position.set(s * 0.42, 0.04, -0.14);
    g.add(boom);
    for (const z of [0.62, -0.72]) {
      const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 14), carbon);
      motor.position.set(s * 0.42, 0.08, z);
      g.add(motor);
      const rotor = new THREE.Group();
      rotor.position.set(s * 0.42, 0.115, z);
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.006, 0.045), blade);
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.28, 40), discMat());
      disc.rotation.x = -Math.PI / 2;
      rotor.add(b, disc);
      rotor.userData = { disc, dir: s * (z > 0 ? 1 : -1) };
      g.add(rotor);
      lift.push(rotor);
    }
    // U-образное оперение на концах балок
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.2, 0.16), white);
    fin.position.set(s * 0.42, 0.13, -0.9);
    g.add(fin);
  }
  const stab = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.02, 0.12), white);
  stab.position.set(0, 0.23, -0.9);
  g.add(stab);
  // Маршевый (толкающий) винт
  const pusher = new THREE.Group();
  pusher.position.set(0, 0, -0.6);
  const pb = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.38, 0.03), blade);
  const pdisc = new THREE.Mesh(new THREE.CircleGeometry(0.19, 32), discMat());
  pusher.add(pb, pdisc);
  pusher.userData = { disc: pdisc };
  g.add(pusher);

  // Бортовые огни: левая консоль (+X) красная, правая зелёная, хвост — белый строб
  const glowTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const x = c.getContext('2d'); const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
  })();
  const light = (color, p, size) => {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    sp.position.copy(p); sp.scale.setScalar(size); g.add(sp); return sp;
  };
  const navL = light(0xff4d5e, new THREE.Vector3(1.21, 0.1, -0.02), 0.16);
  const navR = light(0x3ddc97, new THREE.Vector3(-1.21, 0.1, -0.02), 0.16);
  const strobe = light(0xffffff, new THREE.Vector3(0, 0.25, -0.92), 0.3);

  // Нормализация: радиус описанной сферы = 1 (как в drone.config.json)
  const box = new THREE.Box3().setFromObject(g);
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const wrap = new THREE.Group();
  g.position.sub(sphere.center);
  wrap.add(g);
  wrap.scale.setScalar(1 / sphere.radius);
  wrap.userData = { lift, pusher, navL, navR, strobe, inner: g };
  return wrap;
}

function makeEnv(renderer) {
  // Окружение для отражений белого корпуса: тёмный верх, светлая полоса горизонта, тёмный низ
  const s = new THREE.Scene();
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader: 'varying vec3 v; void main(){ v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'varying vec3 v; void main(){ float y=v.y; vec3 top=vec3(.10,.17,.30); vec3 hz=vec3(.62,.85,1.)*1.4; vec3 bot=vec3(.02,.03,.06); vec3 c = y>0. ? mix(hz, top, pow(clamp(y*3.,0.,1.),.5)) : mix(hz*.5, bot, clamp(-y*6.,0.,1.)); c += vec3(1.)*smoothstep(.96,1.,dot(v, normalize(vec3(-.5,.6,.6))))*3.; gl_FragColor=vec4(c,1.); }',
  });
  s.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), m));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  pm.dispose();
  return rt.texture;
}

/* ---------- Пресеты экранов ---------- */
// close/far: центр дрона и видимый радиус в px; prox 1 = близко (герой), 0 = в марше вдали
const PRESETS = {
  hero: { horizonY: 792, sunX: 1180, dawn: 0, stars: 1, text: [56, 100, 840, 660], plate: [0, 0, 0, 0],
    close: [1040, 470, 380], far: [300, 236, 64], prox: 1 },
  projects: { horizonY: 770, sunX: 900, dawn: 0.22, stars: 0.8, text: [0, 0, 0, 0], plate: [440, 0, 1440, 900],
    close: [230, 340, 100], far: [230, 340, 100], prox: 0.12 },
  contacts: { horizonY: 700, sunX: 1110, dawn: 0.9, stars: 0.5, text: [0, 0, 0, 0], plate: [0, 0, 740, 900],
    close: [1060, 520, 44], far: [1060, 520, 44], prox: 0.1 },
  phone: { horizonY: 668, sunX: 300, dawn: 0, stars: 1, text: [8, 80, 384, 350], plate: [0, 0, 0, 0],
    close: [195, 520, 178], far: [90, 120, 40], prox: 1 },
  'phone-projects': { horizonY: 285, sunX: 300, dawn: 0.15, stars: 0.9, text: [0, 0, 0, 0], plate: [0, 300, 390, 844],
    close: [120, 170, 62], far: [120, 170, 62], prox: 0.12 },
};

const stages = [];

function makeStage(art) {
  const P = PRESETS[art.dataset.scene];
  const W = art.offsetWidth, H = art.offsetHeight;
  const canvas = $('canvas.gl', art);
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (e) {
    art.classList.add('nogl');
    canvas.hidden = true;
    return null;
  }
  renderer.setPixelRatio(dpr);
  renderer.setSize(W, H, false);
  renderer.autoClear = false;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const bgMat = new THREE.ShaderMaterial({
    vertexShader: BG_VERT, fragmentShader: BG_FRAG, depthTest: false, depthWrite: false, toneMapped: false,
    uniforms: {
      uRes: { value: new THREE.Vector2(W, H) }, uDpr: { value: dpr }, uTime: { value: 0 }, uVel: { value: 0 },
      uLines: { value: 1 }, uStars: { value: P.stars }, uBoot: { value: 1 }, uDawn: { value: P.dawn },
      uHorizonY: { value: P.horizonY }, uSunX: { value: P.sunX }, uDrone: { value: new THREE.Vector3() },
      uText: { value: new THREE.Vector4(...P.text) }, uPlate: { value: new THREE.Vector4(...P.plate) },
    },
  });
  const bgScene = new THREE.Scene();
  bgScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bgMat));
  const bgCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const scene = new THREE.Scene();
  scene.environment = makeEnv(renderer);
  scene.environmentIntensity = 0.55;
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 400);
  const hemi = new THREE.HemisphereLight(0x6f8fc0, 0x05070d, 0.5);
  const key = new THREE.DirectionalLight(0xf2f6ff, 2.4); key.position.set(-4, 5, 6);
  const rim = new THREE.DirectionalLight(0x9fd8ff, 2.2); rim.position.set(3, -2, -5);
  scene.add(hemi, key, rim);
  const drone = makeDrone();
  scene.add(drone);

  const st = { art, P, W, H, renderer, bgMat, bgScene, bgCam, scene, cam, drone, key, rim,
    prox: P.prox, vel: 0, dawn: P.dawn, lines: 1, stars: P.stars, boot: 1, time: 0, visible: false,
    lift: 40, pusher: 6, chips: $('.chips', art), chipsOn: null };
  placeChips(st);
  return st;
}

function droneScreen(st) {
  const t = smooth(clamp01(st.prox));
  const [cx0, cy0, r0] = st.P.far, [cx1, cy1, r1] = st.P.close;
  // радиус интерполируем по обратной величине (как глубину), центр — по t
  const R = 1 / lerp(1 / r0, 1 / r1, t);
  return [lerp(cx0, cx1, t), lerp(cy0, cy1, t), R, t];
}

function placeChips(st) {
  if (!st.chips) return;
  const [cx, cy, R] = st.P.close;
  for (const c of $$('.chip[data-ax]', st.chips)) {
    const w = c.offsetWidth, h = c.offsetHeight;
    c.style.left = `${cx + +c.dataset.ax * R - w / 2}px`;
    c.style.top = `${cy + +c.dataset.ay * R - h / 2}px`;
  }
}

function updateStage(st, dt) {
  const { W, H, cam, drone } = st;
  if (!reduced) st.time += dt;
  const [cx, cy, R, t] = droneScreen(st);

  // Ставим дрон так, чтобы его центр попал в (cx, cy), а радиус сферы — в R пикселей
  const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
  const d = 1 / (tanH * (R / (H / 2)));
  const nx = (cx / W) * 2 - 1, ny = 1 - (cy / H) * 2;
  drone.position.set(nx * d * tanH * cam.aspect, ny * d * tanH, -d);

  // Поза: близко — вид 3/4 сверху, носом к зрителю влево; вдали — бок, курс влево, крен
  const cruise = 1 - t;
  const bob = reduced ? 0 : Math.sin(st.time * 1.3) * 0.015;
  drone.rotation.set(lerp(0.12, 0.34, t) + bob, lerp(-1.45, -0.62, t), lerp(-0.22, 0.06, t) + bob * 0.6, 'XYZ');

  // Винты: подъёмные останавливаются и паркуются вдоль балки, маршевый раскручивается
  const { lift, pusher, navL, navR, strobe } = drone.userData;
  const liftTarget = reduced ? 0 : 42 * smooth(clamp01((t - 0.25) / 0.6));
  st.lift = lerp(st.lift, liftTarget, 1 - Math.exp(-dt * 2.5));
  for (const r of lift) {
    if (st.lift > 0.6) r.rotation.y += st.lift * dt * r.userData.dir;
    else r.rotation.y = lerp(r.rotation.y, Math.round(r.rotation.y / Math.PI) * Math.PI, 1 - Math.exp(-dt * 4));
    r.userData.disc.material.opacity = Math.min(0.2, st.lift / 42 * 0.2);
    r.children[0].visible = st.lift < 20;
  }
  const pushTarget = reduced ? 0 : lerp(70, 8, t);
  st.pusher = lerp(st.pusher, pushTarget, 1 - Math.exp(-dt * 2));
  pusher.rotation.z += st.pusher * dt;
  pusher.userData.disc.material.opacity = Math.min(0.18, st.pusher / 70 * 0.18);
  pusher.children[0].visible = st.pusher < 25;
  const blink = reduced ? 1 : 0.75 + 0.25 * Math.sin(st.time * 3);
  navL.material.opacity = navR.material.opacity = blink * st.boot;
  strobe.material.opacity = reduced ? 0 : (st.time % 1.4 < 0.07 ? 1 : 0) * st.boot;

  // Свет к рассвету теплеет
  st.key.color.set(0xf2f6ff).lerp(new THREE.Color(0xffd2b0), st.dawn * 0.6);
  st.rim.color.set(0x9fd8ff).lerp(new THREE.Color(0xffc9a3), st.dawn * 0.7);

  const u = st.bgMat.uniforms;
  u.uTime.value = st.time; u.uVel.value = st.vel; u.uLines.value = st.lines; u.uStars.value = st.stars;
  u.uBoot.value = st.boot; u.uDawn.value = st.dawn;
  u.uDrone.value.set(cx, cy, R * 0.62);

  // Имя и заголовки «на скорости»
  // отклик на прокрутку: наклон до −6 (как в motion-tokens), заточка до 60; −12 — только во входе
  st.art.style.setProperty('--slnt', (-6 * Math.min(1, Math.abs(st.vel) / 0.9)).toFixed(2));
  st.art.style.setProperty('--shrp', (60 * Math.min(1, Math.abs(st.vel) / 0.9)).toFixed(1));

  // Чипы: видны при близости ≥ 0,7 (порог из drone.config.json)
  if (st.chips) {
    const on = st.prox >= 0.7 && st.boot > 0.99;
    if (on !== st.chipsOn) { st.chips.classList.toggle('on', on); st.chipsOn = on; }
  }

  const r = st.renderer;
  r.clear();
  r.render(st.bgScene, st.bgCam);
  r.render(st.scene, cam);
}

/* ---------- Простые твины ---------- */
const tweens = new Set();
function tween(ms, fn, done) {
  const tw = { t0: performance.now(), ms, fn, done };
  tweens.add(tw);
  return tw;
}
function runTweens(now) {
  for (const tw of tweens) {
    const k = clamp01((now - tw.t0) / tw.ms);
    tw.fn(k);
    if (k >= 1) { tweens.delete(tw); tw.done && tw.done(); }
  }
}

/* ---------- Сценарии демо ---------- */
const byId = (id) => stages.find((s) => s && s.art.id === id);
function restartAnim(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

const acts = {
  boot() {
    for (const id of ['art-hero', 'art-phone']) {
      const st = byId(id); if (!st) continue;
      st.boot = 0; st.lines = 0; st.stars = 0; st.prox = 0.45; st.vel = 0;
      const name = $('.hero-name', st.art), copy = $('.hero-copy', st.art);
      name.style.setProperty('--d', '600ms');
      restartAnim(name, 'wind');
      copy.animate([{ opacity: 0, filter: 'blur(8px)' }, { opacity: 1, filter: 'blur(0)' }],
        { duration: 700, delay: 1500, easing: 'cubic-bezier(.2,.7,0,1)', fill: 'backwards' });
      tween(900, (k) => { st.boot = easeOut(k); });
      tween(1600, (k) => { st.lines = smooth(clamp01((k - 0.25) / 0.75)); st.stars = st.P.stars * smooth(clamp01((k - 0.2) / 0.8)); });
      tween(2200, (k) => { st.prox = lerp(0.45, 1, easeOut(clamp01((k - 0.4) / 0.6))); });
    }
  },
  gust() {
    for (const id of ['art-hero', 'art-projects']) {
      const st = byId(id); if (!st) continue;
      tween(1800, (k) => { st.vel = Math.sin(Math.PI * k) * 0.9 * (1 - k * 0.3); }, () => { st.vel = 0; });
    }
  },
  depart() {
    const st = byId('art-hero'); if (!st) return;
    const from = st.prox;
    tween(2400, (k) => { st.prox = lerp(from, 0, easeInOut(k)); }, () =>
      setTimeout(() => tween(1900, (k) => { st.prox = easeOut(k); }), 900));
  },
  chips() {
    const st = byId('art-hero'); if (!st) return;
    st.chips.classList.remove('on'); st.chipsOn = false; void st.chips.offsetWidth;
    setTimeout(() => { st.chipsOn = null; }, 60);
  },
  condense() {
    const rail = $('#art-projects .rail');
    restartAnim(rail, 'condense');
    const h = $('#art-projects .sec-h'); h.style.setProperty('--d', '420ms'); restartAnim(h, 'wind');
  },
  wind() {
    for (const h of $$('.sec-h')) { h.style.setProperty('--d', '0ms'); restartAnim(h, 'wind'); }
  },
  row() {
    const rows = $$('#art-projects .row').slice(0, 4);
    rows.forEach((r, i) => setTimeout(() => {
      r.classList.add('demo-hover');
      setTimeout(() => r.classList.remove('demo-hover'), 1100);
    }, i * 650));
  },
  dawn() {
    const st = byId('art-contacts'); if (!st) return;
    const input = $('[data-for="art-contacts"] [data-param="dawn"]');
    tween(3600, (k) => { st.dawn = 0.95 * easeInOut(k); st.stars = 0.9 * (1 - k * 0.5); input.value = st.dawn; });
  },
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const art = b.closest('.controls')?.dataset.for;
  if (art) document.getElementById(art)?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
  acts[b.dataset.act]?.();
});
document.addEventListener('input', (e) => {
  const inp = e.target.closest('[data-param]');
  if (!inp) return;
  const st = byId(inp.closest('.controls').dataset.for);
  if (st) st[inp.dataset.param] = +inp.value;
});
$('#rm').checked = reduced;
$('#rm').addEventListener('change', (e) => {
  reduced = e.target.checked;
  document.body.classList.toggle('rm', reduced);
  document.documentElement.classList.toggle('force-motion', !reduced);
  if (reduced) for (const st of stages) if (st) { st.vel = 0; st.boot = 1; st.lines = 1; }
});
$('#nogl').addEventListener('change', (e) => {
  for (const art of $$('.art')) {
    art.classList.toggle('nogl', e.target.checked);
    $('canvas.gl', art).hidden = e.target.checked;
  }
});
document.body.classList.toggle('rm', reduced);

/* ---------- Запуск ---------- */
(async () => {
await document.fonts.ready;
for (const art of $$('.art[data-scene]')) stages.push(makeStage(art));
const io = new IntersectionObserver((ents) => {
  for (const en of ents) { const st = stages.find((s) => s && s.art === en.target); if (st) st.visible = en.isIntersecting; }
}, { rootMargin: '100px' });
for (const st of stages) if (st) io.observe(st.art);

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  runTweens(now);
  for (const st of stages) if (st && st.visible) updateStage(st, dt);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
if (!reduced) acts.boot();
})();
