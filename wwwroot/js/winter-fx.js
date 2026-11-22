/*
 * winter-fx.js — Christmas overlay: falling icons, snow/frost shader, cold tint,
 * and a clickable "star" pickup that the server can drop for a user.
 *
 * Self-contained: creates its own layers right after #map. Needs nothing from
 * Tailwind (all styles are inline / injected).
 *
 * Public API (window.WinterFX):
 *   enable() / disable() / toggle() / isEnabled()
 *   setLayer('sprites' | 'atmo' | 'frost' | 'tint', bool)   getLayers()
 *   triggerStar(id)      // call with the id from the user-state poll
 */
(() => {
'use strict';

/* =========================================================================
   CONFIG
   ========================================================================= */

const ICON_BASE = '/img/events/christmas/';

// src:    image path
// weight: relative chance of being picked (normalised over all entries; 0 = never falls by itself)
// size:   longest side on screen, in CSS px (multiples of the PNG size look crispest)
// item:   true → rocks gently, always fully opaque, falls a bit slower (for rare drops / memes)
const ICONS = [
  { src: ICON_BASE + 'flake_1.png',     weight: 0.30,  size: 10 },
  { src: ICON_BASE + 'flake_2.png',     weight: 0.30,  size: 13 },
  { src: ICON_BASE + 'flake_3.png',     weight: 0.20,  size: 19 },
  { src: ICON_BASE + 'flake_4.png',     weight: 0.13,  size: 25 },
  { src: ICON_BASE + 'flake_5.png',     weight: 0.07,  size: 31 },
  { src: ICON_BASE + 'candycane.png',   weight: 0.005, size: 40, item: true },
  { src: ICON_BASE + 'bauble.png',      weight: 0.005, size: 38, item: true },
  { src: ICON_BASE + 'gift.png',        weight: 0.005, size: 34, item: true },
  { src: ICON_BASE + 'gingerbread.png', weight: 0.005, size: 38, item: true },
  // { src: ICON_BASE + 'some_meme.png', weight: 0.001, size: 48, item: true },
];

const SIZE_VARIATION = 0.22;     // ±22% size per spawned icon. Bigger icons are treated as "nearer":
                                 // they fall faster and are more opaque.
const DENSITY = 1;               // overall multiplier on icon count
const AREA_PER_ICON = 19000;     // CSS px² of screen per icon at DENSITY 1 (≈110 on 1920×1080)
const MAX_ICONS = 220;           // hard cap regardless of screen size
const FALL_SPEED = [24, 92];     // px/s, far → near
const ITEM_FALL_FACTOR = 0.7;    // items fall at 70% speed
const MIN_FALL = 6;              // px/s floor so updrafts never make icons float upward
const SWAY = [6, 22];            // px side-to-side amplitude range
const ITEM_ROCK_DEG = 13;        // max tilt for items
const FAR_ALPHA = 0.55;          // opacity of the farthest flakes (nearest = 1)

const WIND = {
    MAX: 140,               // px/s — hard cap on wind strength
  MIN_FRACTION: 0.4,    // a non-calm target is at least 25% of MAX
  CALM_CHANCE: 0.1,     // chance each new target is (almost) still air
  FLIP_CHANCE: 0.1,      // chance each new target blows the other way
  RETARGET: [6, 14],    // s between picking a new target
  RESPONSE: 5,           // s to (roughly) settle on a target — higher = lazier
  MAX_CHANGE: 35,        // px/s per second — fastest the wind may strengthen/weaken/turn
  ACCEL: 18,              // how abruptly a change may begin or end — lower = softer ramps
  VERTICAL: 0.25,        // vertical component, as a fraction of horizontal (+ pushes down, − lifts)
  GUST: 0.3,            // small wobble on top, fraction of current strength
  GUST_SPEED: 0.7,       // wobble frequency
  ITEM_FACTOR: [0.6, 1.1], // how much the wind moves far → near icons
};

const STAR = {
  src: ICON_BASE + 'star.png',
  size: 44,                // CSS px
  speed: [35, 55],         // px/s horizontal drift across the screen
  fall: 3,                 // px/s slow sink while crossing
  bob: 14,                 // px vertical bob
  yRange: [0.12, 0.5],     // starting height, fraction of the screen
  windInfluence: 0.25,
  hitPadding: 14,          // extra tappable px around the star
  claimPath: '/ClaimStar', // appended to the global `url` if it exists
  messages: {
    found: 'You found 1 star! ⭐',
    failed: 'That star slipped away…',
    offline: "Couldn't reach the server, so the star wasn't counted.",
    loggedOut: 'Log in to collect stars ⭐',
  },
};

const SHADER = {
  renderScale: 0.6,  // the shader renders at 60% resolution then stretches (main perf lever)
  snow: 1,           // strength of the soft snow layer
  frost: 1,          // strength of the frosted edges
  mist: 0.22,        // ground mist strength
};

const TINT = {
  opacity: 0.28,
  background: 'linear-gradient(180deg, #5d8fe0 0%, #7fb0ff 100%)',
  blend: 'soft-light',
};

const Z = { layers: 0, star: 5, toast: 60 };  // layers sit under your UI (controls are z-0..z-50 and come later in the DOM)
const MAX_DPR = 2;
const STORAGE_KEY = 'winterfx';
const TOGGLE_BUTTON_ID = 'winterToggle';

/* =========================================================================
   STATE / PREFS
   ========================================================================= */

const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const S = {
  enabled: true,
  layers: { sprites: !reducedMotion, atmo: !reducedMotion, frost: true, tint: true },
};
try {
  const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
  if (saved) { S.enabled = saved.enabled !== false; Object.assign(S.layers, saved.layers); }
} catch (_) { /* storage blocked: defaults */ }
const savePrefs = () => { try { localStorage.setItem(STORAGE_KEY, JSON.stringify(S)); } catch (_) {} };

const lerp = (r, t) => r[0] + (r[1] - r[0]) * t;
const rand = Math.random;

/* =========================================================================
   DOM
   ========================================================================= */

const css = document.createElement('style');
css.textContent = `
.wfx-layer{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:${Z.layers};transition:opacity .5s}
.wfx-hidden{opacity:0!important}
.wfx-star{position:fixed;left:0;top:0;z-index:${Z.star};padding:${STAR.hitPadding}px;margin:0;border:0;background:none;
  cursor:pointer;pointer-events:auto;touch-action:manipulation;will-change:transform;display:none;-webkit-tap-highlight-color:transparent}
.wfx-star img{display:block;width:${STAR.size}px;height:${STAR.size}px;image-rendering:pixelated;animation:wfx-glow 1.6s ease-in-out infinite}
.wfx-star:focus-visible{outline:2px solid #ffd75a;outline-offset:2px;border-radius:50%}
.wfx-star.wfx-claimed img{animation:wfx-pop .35s ease-out forwards}
@keyframes wfx-glow{0%,100%{filter:drop-shadow(0 0 3px #ffd75a) drop-shadow(0 0 9px #ffe9a0aa)}50%{filter:drop-shadow(0 0 6px #ffd75a) drop-shadow(0 0 18px #ffe9a0dd)}}
@keyframes wfx-pop{to{transform:scale(1.9);opacity:0}}
.wfx-toast{position:fixed;left:50%;top:16px;z-index:${Z.toast};transform:translate(-50%,-90px);pointer-events:none;
  background:#1f2a44;color:#ffe9a3;padding:8px 14px;border-radius:10px;font-weight:600;font-size:14px;
  box-shadow:0 6px 20px #0004;transition:transform .45s cubic-bezier(.2,.9,.3,1.3)}
.wfx-toast.wfx-show{transform:translate(-50%,0)}`;
document.head.appendChild(css);

const mk = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };
const tintEl = mk('div', 'wfx-layer');
tintEl.style.background = TINT.background;
tintEl.style.mixBlendMode = TINT.blend;
const spriteCanvas = mk('canvas', 'wfx-layer');
spriteCanvas.style.imageRendering = 'pixelated';
const atmoCanvas = mk('canvas', 'wfx-layer');
const starBtn = mk('button', 'wfx-star');
starBtn.type = 'button';
starBtn.setAttribute('aria-label', 'Catch the star');
const starImg = mk('img');
starImg.alt = '';
starImg.draggable = false;
starBtn.appendChild(starImg);
const toastEl = mk('div', 'wfx-toast');
toastEl.setAttribute('role', 'status');

[tintEl, spriteCanvas, atmoCanvas, starBtn].forEach((e) => e.setAttribute('aria-hidden', e === starBtn ? 'false' : 'true'));

function mountDom() {
  const map = document.getElementById('map');
  if (map) map.after(tintEl, spriteCanvas, atmoCanvas);
  else document.body.prepend(tintEl, spriteCanvas, atmoCanvas);
  document.body.append(starBtn, toastEl);
}

let toastTimer = 0;
function toast(msg) {
  toastEl.textContent = msg;
  toastEl.classList.add('wfx-show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('wfx-show'), 3200);
}

/* =========================================================================
   ICONS
   ========================================================================= */

const pool = ICONS.filter((e) => e.weight > 0).map((e) => ({ ...e, img: null, ready: false }));
let iconsLoaded = false;
function loadIcons() {
  if (iconsLoaded) return;
  iconsLoaded = true;
  for (const e of pool) {
    e.img = new Image();
    e.img.decoding = 'async';
    e.img.onload = () => { e.ready = true; };
    e.img.onerror = () => console.warn('[WinterFX] failed to load', e.src);
    e.img.src = e.src;
  }
  starImg.src = STAR.src;
}

function pickIcon() {
  let total = 0;
  for (const e of pool) if (e.ready) total += e.weight;
  if (total <= 0) return null;
  let r = rand() * total;
  for (const e of pool) if (e.ready && (r -= e.weight) < 0) return e;
  return null;
}

/* =========================================================================
   WIND — a smoothly steered vector. Every few seconds a new target is chosen;
   the wind eases toward it through a critically damped spring with a capped
   acceleration, so it slowly builds, fades, and passes through calm when it
   changes direction. Nothing here depends on absolute time.
   ========================================================================= */

function createWind(cfg) {
  const w = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, next: 0, g1: 0, g2: 0, gx: 0, gy: 0 };

  function retarget() {
    const dir = Math.sign(w.tx) || (rand() < 0.5 ? -1 : 1);
    const sign = rand() < cfg.FLIP_CHANCE ? -dir : dir;
    const mag = rand() < cfg.CALM_CHANCE
      ? rand() * cfg.MAX * 0.08
      : cfg.MAX * lerp([cfg.MIN_FRACTION, 1], rand());
    w.tx = sign * mag;
    w.ty = (rand() * 2 - 1) * cfg.VERTICAL * mag;
    w.next = lerp(cfg.RETARGET, rand());
  }

  function step(dt) {
    if (dt <= 0) return;
    if ((w.next -= dt) <= 0) retarget();

    const om = 5 / cfg.RESPONSE;
    let ax = (w.tx - w.x) * om * om - 2 * om * w.vx;
    let ay = (w.ty - w.y) * om * om - 2 * om * w.vy;
    const a = Math.hypot(ax, ay);
    if (a > cfg.ACCEL) { ax *= cfg.ACCEL / a; ay *= cfg.ACCEL / a; }
    w.vx += ax * dt; w.vy += ay * dt;
    const c = Math.hypot(w.vx, w.vy);
    if (c > cfg.MAX_CHANGE) { w.vx *= cfg.MAX_CHANGE / c; w.vy *= cfg.MAX_CHANGE / c; }
    w.x += w.vx * dt; w.y += w.vy * dt;

    const m = Math.hypot(w.x, w.y);
    if (m > cfg.MAX) { w.x *= cfg.MAX / m; w.y *= cfg.MAX / m; }

    // bounded wobble on top (phases wrapped, so no drift over long sessions)
    const TAU = Math.PI * 2;
    w.g1 = (w.g1 + dt * cfg.GUST_SPEED) % TAU;
    w.g2 = (w.g2 + dt * cfg.GUST_SPEED * 2.3) % TAU;
    const gust = 1 + cfg.GUST * (Math.sin(w.g1) * 0.6 + Math.sin(w.g2) * 0.4);
    w.gx = w.x * gust;
    w.gy = w.y * gust;
  }

  retarget();
  w.x = w.tx * 0.3;
  return { state: w, step };
}

const wind = createWind(WIND);

/* =========================================================================
   SPRITE LAYER (2D canvas)
   ========================================================================= */

const ctx = spriteCanvas.getContext('2d');
let VW = 0, VH = 0, DPR = 1;
const parts = [];
const sparks = [];
let clock = 0;
let needSort = false;

function spawn(p, initial) {
  const e = pickIcon();
  p.e = e;
  if (!e) return;
  const v = rand();                                     // 0 = far/small, 1 = near/big
  const f = 1 + (v * 2 - 1) * SIZE_VARIATION;
  const nw = e.img.naturalWidth, nh = e.img.naturalHeight, max = Math.max(nw, nh);
  p.v = v;
  p.w = e.size * f * nw / max;
  p.h = e.size * f * nh / max;
  p.vy = lerp(FALL_SPEED, v) * (e.item ? ITEM_FALL_FACTOR : 1);
  p.alpha = e.item ? 1 : FAR_ALPHA + (1 - FAR_ALPHA) * v;
  p.windK = lerp(WIND.ITEM_FACTOR, v);
  p.swayA = lerp(SWAY, rand()) * (0.5 + v);
  p.swayF = 0.4 + rand() * 0.9;
  p.phase = rand() * Math.PI * 2;
  p.x = rand() * VW;
  p.y = initial ? rand() * VH : -p.h - rand() * 60;
  needSort = true;
}

function syncCount() {
  const want = Math.min(MAX_ICONS, Math.round((VW * VH) / AREA_PER_ICON * DENSITY));
  while (parts.length < want) { const p = {}; spawn(p, true); parts.push(p); }
  if (parts.length > want) parts.length = want;
}

function drawSprites(dt) {
  const W = wind.state;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, spriteCanvas.width, spriteCanvas.height);
  if (needSort) { parts.sort((a, b) => (a.v || 0) - (b.v || 0)); needSort = false; }

  const margin = 50, span = VW + margin * 2;
  for (const p of parts) {
    if (!p.e) { spawn(p, true); if (!p.e) continue; }
    p.y += Math.max(MIN_FALL, p.vy + W.gy * p.windK) * dt;
    p.x += W.gx * p.windK * dt;
    p.x = ((p.x + margin) % span + span) % span - margin;   // wrap sideways
    if (p.y > VH + margin) { spawn(p, false); if (!p.e) continue; }

    const sway = Math.sin(clock * p.swayF + p.phase) * p.swayA;
    const cx = p.x + sway, cy = p.y;
    const dw = Math.round(p.w * DPR), dh = Math.round(p.h * DPR);
    ctx.globalAlpha = p.alpha;
    if (p.e.item) {
      ctx.setTransform(1, 0, 0, 1, Math.round(cx * DPR), Math.round(cy * DPR));
      ctx.rotate(Math.sin(clock * p.swayF * 1.3 + p.phase) * ITEM_ROCK_DEG * Math.PI / 180);
      ctx.drawImage(p.e.img, -(dw >> 1), -(dh >> 1), dw, dh);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    } else {
      ctx.drawImage(p.e.img, Math.round(cx * DPR - dw / 2), Math.round(cy * DPR - dh / 2), dw, dh);
    }
  }

  // star sparkles
  const sz = Math.max(1, Math.round(2 * DPR));
  for (let i = sparks.length - 1; i >= 0; i--) {
    const s = sparks[i];
    if ((s.life -= dt * s.decay) <= 0) { sparks.splice(i, 1); continue; }
    s.x += s.vx * dt; s.y += s.vy * dt;
    ctx.globalAlpha = s.life;
    ctx.fillStyle = s.gold ? '#ffd24a' : '#fff6c8';
    ctx.fillRect(Math.round(s.x * DPR), Math.round(s.y * DPR), sz, sz);
  }
  ctx.globalAlpha = 1;
}

/* =========================================================================
   ATMOSPHERE SHADER (WebGL)
   Fix for the draft's "wind gets faster over time" bug: the draft computed
   position as time × current wind, so every wind change jumped further the
   longer the page was open. Now every motion is integrated on the CPU as an
   offset (offset += velocity × dt) and wrapped into a period the noise
   repeats on, so it also stays precise after hours.
   ========================================================================= */

const gl = atmoCanvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false, depth: false, stencil: false });
const PERIOD = 256;                     // noise period in cells — offsets wrap at this
const PHASE_PERIOD = Math.PI * 20;      // all shader time frequencies (0.6, 1.3, 3) complete whole cycles in this
const LAYERS = [                        // scale = cells per screen height, fall = cells/s, parallax = wind response
  { scale: 34, fall: 3.2, parallax: 0.5, off: [0, 0] },
  { scale: 17, fall: 2.6, parallax: 0.8, off: [0, 0] },
  { scale: 7,  fall: 1.5, parallax: 1.2, off: [0, 0] },
];
const mistOff = [0, 0];
let phase = 0;
let glProg = null, U = {};
let amt = 0, frost = 0;                  // eased layer strengths

const VS = 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}';
const FS = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 uRes, uL0, uL1, uL2, uMist;
uniform float uPhase, uAmt, uFrost, uMistAmt;
const float P = ${PERIOD.toFixed(1)};

float hash(vec2 p){ p = mod(p, P); p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x), mix(hash(i+vec2(0.,1.)),hash(i+vec2(1.,1.)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.+vec2(17.,31.); a*=.5; } return v; }

float snow(vec2 uv, float scale, vec2 off, float soft, float fill, float seed){
  vec2 g = uv*scale + off;
  g.x += sin(g.y*0.3436117 + uPhase*.6 + seed) * .35;   // 0.3436 = 2pi*14/256, keeps the pattern periodic
  vec2 id = floor(g), f = fract(g) - .5;
  float h = hash(id + seed);
  vec2 o = (vec2(hash(id+seed+3.1), hash(id+seed+7.7)) - .5) * .5;
  o.x += sin(uPhase*1.3 + h*6.2832) * .12;
  float r = .05 + .07*hash(id+seed+1.7);
  float d = length(f - o);
  return (1. - smoothstep(r*soft, r, d)) * step(1.-fill, h);
}

void main(){
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / uRes.y;
  vec2 q = frag / uRes;
  vec3 col = vec3(0.); float a = 0.;

  if (uAmt > .001) {
    float s = snow(uv, 34., uL0, .25, .55, 0.)  * .55
            + snow(uv, 17., uL1, .2,  .45, 11.3) * .75
            + snow(uv, 7.,  uL2, 0.,  .25, 23.7) * .32;
    float mist = smoothstep(.45, 0., q.y) * (.55 + .45*fbm(vec2(q.x*3., q.y*5.) + uMist)) * uMistAmt;
    float sa = clamp(s, 0., 1.) * uAmt, ma = mist * uAmt;
    col = vec3(.95,.98,1.)*sa + vec3(.82,.9,1.)*ma*(1.-sa);
    a = sa + ma*(1.-sa);
  }
  if (uFrost > .001) {
    float e = min(min(q.x, 1.-q.x)*uRes.x, min(q.y, 1.-q.y)*uRes.y) / uRes.y;
    float fr = smoothstep(.16, 0., e + (fbm(uv*6.) - .5)*.10) * (.65 + .35*fbm(uv*28. + 3.));
    vec2 cell = floor(frag/3.);
    float tw = step(.997, hash(cell)) * (.5 + .5*sin(uPhase*3. + hash(cell+1.)*20.));
    float fa = clamp(fr*.6 + tw*fr*.8, 0., .85) * uFrost;
    col = col*(1.-fa) + vec3(.86,.93,1.)*fa;
    a = a + fa*(1.-a);
  }
  gl_FragColor = vec4(col, a);
}`;

function initGL() {
  if (!gl) return false;
  try {
    const sh = (type, src) => {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    glProg = gl.createProgram();
    gl.attachShader(glProg, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(glProg, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(glProg);
    if (!gl.getProgramParameter(glProg, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(glProg));
    gl.useProgram(glProg);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(glProg, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ['uRes', 'uL0', 'uL1', 'uL2', 'uMist', 'uPhase', 'uAmt', 'uFrost', 'uMistAmt'])
      U[n] = gl.getUniformLocation(glProg, n);
    gl.clearColor(0, 0, 0, 0);
    return true;
  } catch (err) {
    console.warn('[WinterFX] shader disabled:', err);
    glProg = null;
    return false;
  }
}
let glOK = initGL();
atmoCanvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); glOK = false; });
atmoCanvas.addEventListener('webglcontextrestored', () => { glOK = initGL(); resize(); });

const wrapP = (v) => ((v % PERIOD) + PERIOD) % PERIOD;

function drawShader(dt) {
  if (!glOK) return;
  const k = 1 - Math.exp(-dt * 4);
  amt += ((S.layers.atmo ? SHADER.snow : 0) - amt) * k;
  frost += ((S.layers.frost ? SHADER.frost : 0) - frost) * k;

  // integrate motion (independent of how long the page has been open)
  const W = wind.state;
  phase = (phase + dt) % PHASE_PERIOD;
  for (const L of LAYERS) {
    L.off[0] = wrapP(L.off[0] - (W.gx / VH) * L.scale * L.parallax * dt);
    L.off[1] = wrapP(L.off[1] + (L.fall + (W.gy / VH) * L.scale * L.parallax) * dt);
  }
  mistOff[0] = wrapP(mistOff[0] - (W.gx / VW) * 3 * 0.6 * dt);
  mistOff[1] = wrapP(mistOff[1] - 0.03 * dt);

  if (amt < 0.002 && frost < 0.002) { gl.clear(gl.COLOR_BUFFER_BIT); return; }
  gl.uniform2f(U.uRes, atmoCanvas.width, atmoCanvas.height);
  gl.uniform2f(U.uL0, LAYERS[0].off[0], LAYERS[0].off[1]);
  gl.uniform2f(U.uL1, LAYERS[1].off[0], LAYERS[1].off[1]);
  gl.uniform2f(U.uL2, LAYERS[2].off[0], LAYERS[2].off[1]);
  gl.uniform2f(U.uMist, mistOff[0], mistOff[1]);
  gl.uniform1f(U.uPhase, phase);
  gl.uniform1f(U.uAmt, amt);
  gl.uniform1f(U.uFrost, frost);
  gl.uniform1f(U.uMistAmt, SHADER.mist);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
}

/* =========================================================================
   STAR — only appears when triggerStar(id) is called; the only clickable part
   ========================================================================= */

const starState = { cur: null, queue: [], seen: new Set() };

function triggerStar(id) {
  if (id === null || id === undefined || !S.enabled) return;
  const key = String(id);
  if (starState.seen.has(key)) return;        // the poll repeats every 5s; show each id once
  starState.seen.add(key);
  if (starState.cur) starState.queue.push(id);
  else launchStar(id);
}

function launchStar(id) {
  loadIcons();
  const fromLeft = rand() < 0.5;
  const half = STAR.size / 2 + STAR.hitPadding;
  starState.cur = {
    id,
    x: fromLeft ? -half : VW + half,
    y0: VH * lerp(STAR.yRange, rand()),
    vx: (fromLeft ? 1 : -1) * lerp(STAR.speed, rand()),
    t: 0, sink: 0, claimed: false,
  };
  starBtn.classList.remove('wfx-claimed');
  starBtn.disabled = false;
  starBtn.style.display = 'block';
}

function endStar() {
  starState.cur = null;
  starBtn.style.display = 'none';
  const next = starState.queue.shift();
  if (next !== undefined) setTimeout(() => { if (S.enabled && !starState.cur) launchStar(next); }, 1500);
}

function starPos(st) {
  return { x: st.x, y: st.y0 + st.sink + Math.sin(st.t * 1.1) * STAR.bob };
}

function updateStar(dt) {
  const st = starState.cur;
  if (!st || st.claimed) return;
  st.t += dt;
  st.x += (st.vx + wind.state.gx * STAR.windInfluence) * dt;
  st.sink += STAR.fall * dt;
  const { x, y } = starPos(st);
  const half = STAR.size / 2 + STAR.hitPadding;
  starBtn.style.transform = `translate3d(${(x - half).toFixed(1)}px,${(y - half).toFixed(1)}px,0) rotate(${(Math.sin(st.t * 0.9) * 8).toFixed(2)}deg)`;

  if (S.layers.sprites && rand() < 0.5) {
    sparks.push({ x: x + (rand() - 0.5) * STAR.size * 0.6, y: y + (rand() - 0.5) * STAR.size * 0.4,
      vx: -Math.sign(st.vx) * (8 + rand() * 14), vy: (rand() - 0.3) * 10, life: 1, decay: 1.2, gold: rand() < 0.5 });
  }

  const gone = (st.vx > 0 && x > VW + half * 2) || (st.vx < 0 && x < -half * 2) || y > VH + half;
  if (gone) endStar();
}

async function claimStar() {
  const st = starState.cur;
  if (!st || st.claimed) return;
  st.claimed = true;
  starBtn.disabled = true;
  starBtn.classList.add('wfx-claimed');
  const { x, y } = starPos(st);
  for (let i = 0; i < 26; i++) {
    const a = rand() * Math.PI * 2, sp = 40 + rand() * 90;
    sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: 1.6, gold: rand() < 0.6 });
  }
  setTimeout(endStar, 380);

  const token = typeof tokenUser !== 'undefined' ? tokenUser : null;   // eslint-disable-line no-undef
  const uid = typeof userID !== 'undefined' ? userID : null;           // eslint-disable-line no-undef
  if (!token || !uid) { toast(STAR.messages.loggedOut); return; }
  const base = typeof url !== 'undefined' ? url : '';                  // eslint-disable-line no-undef

  try {
    const res = await fetch(base + STAR.claimPath, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ Token: token, UserId: uid, StarId: st.id }),
    });
    let data = null;
    try { data = await res.json(); } catch (_) { /* empty / non-JSON body */ }
    if (res.ok && (!data || data.ok !== false)) toast((data && data.message) || STAR.messages.found);
    else toast((data && data.message) || STAR.messages.failed);
  } catch (_) {
    toast(STAR.messages.offline);
  }
}
starBtn.addEventListener('click', claimStar);
starBtn.addEventListener('pointerdown', (e) => e.stopPropagation());

/* =========================================================================
   LOOP / LIFECYCLE
   ========================================================================= */

let raf = 0, last = 0;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  VW = window.innerWidth; VH = window.innerHeight;
  spriteCanvas.width = Math.round(VW * DPR);
  spriteCanvas.height = Math.round(VH * DPR);
  ctx.imageSmoothingEnabled = false;
  atmoCanvas.width = Math.max(1, Math.round(VW * SHADER.renderScale));
  atmoCanvas.height = Math.max(1, Math.round(VH * SHADER.renderScale));
  if (glOK) gl.viewport(0, 0, atmoCanvas.width, atmoCanvas.height);
  syncCount();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
  last = now;
  clock += dt;
  wind.step(dt);
  if (S.layers.sprites) drawSprites(dt);
  updateStar(dt);
  drawShader(dt);
}

function applyLayers() {
  tintEl.style.opacity = S.enabled && S.layers.tint ? String(TINT.opacity) : '0';
  spriteCanvas.classList.toggle('wfx-hidden', !(S.enabled && S.layers.sprites));
  atmoCanvas.classList.toggle('wfx-hidden', !S.enabled);
  if (!S.layers.sprites) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, spriteCanvas.width, spriteCanvas.height); }
}

function start() {
  loadIcons();
  resize();
  applyLayers();
  if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
}

function stop() {
  cancelAnimationFrame(raf); raf = 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, spriteCanvas.width, spriteCanvas.height);
  if (glOK) gl.clear(gl.COLOR_BUFFER_BIT);
  amt = frost = 0;
  sparks.length = 0;
  // drop any pending star so a later poll can bring it back once re-enabled
  if (starState.cur) starState.seen.delete(String(starState.cur.id));
  starState.queue.forEach((id) => starState.seen.delete(String(id)));
  starState.queue.length = 0;
  starState.cur = null;
  starBtn.style.display = 'none';
  applyLayers();
}

let toggleBtn = null;
function reflectButton() {
  if (!toggleBtn) return;
  toggleBtn.style.opacity = S.enabled ? '' : '0.5';
  toggleBtn.title = S.enabled ? 'Hide winter effects' : 'Show winter effects';
  toggleBtn.setAttribute('aria-pressed', String(S.enabled));
}

function setEnabled(on) {
  S.enabled = !!on;
  savePrefs();
  reflectButton();
  if (S.enabled) start(); else stop();
}

function setLayer(name, on) {
  if (!(name in S.layers)) return;
  S.layers[name] = !!on;
  savePrefs();
  applyLayers();
}

let resizeQueued = false;
window.addEventListener('resize', () => {
  if (resizeQueued) return;
  resizeQueued = true;
  requestAnimationFrame(() => { resizeQueued = false; if (S.enabled) resize(); });
});

function init() {
  mountDom();
  toggleBtn = document.getElementById(TOGGLE_BUTTON_ID);
  if (toggleBtn) toggleBtn.addEventListener('click', () => setEnabled(!S.enabled));
  reflectButton();
  if (S.enabled) start(); else applyLayers();
}

window.WinterFX = {
  enable: () => setEnabled(true),
  disable: () => setEnabled(false),
  toggle: () => setEnabled(!S.enabled),
  isEnabled: () => S.enabled,
  setLayer,
  getLayers: () => ({ ...S.layers }),
  triggerStar,
};

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
})();
