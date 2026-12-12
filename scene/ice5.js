// ice v5: real-time WebGL2 port of the Opus ice-field scene (ice_field_gif.py), portrait, drawn UNDER the baked ice cubes.
// One fragment shader: night sky + aurora + stars, perspective sea with swells, ice-field edge with rim + surf foam, ice field
// (flowing deep-blue water + tileable caustics + Voronoi old cracks + thickness/frost + Fresnel + sheen + impact ripples).
// Canvas 2D overlay (CSS px): bergs, bobbing floes, splashes, impact cracks / shards / flash (clipped OUT of the board).
// Time: one loop of P seconds drives every periodic term with integer multiples of th = 2*pi*phase -> seamless loop.
import { boardGeo } from './board.js';

export const ICE5 = { P: 16, scale: 0.5, darken: 0.45, desat: 0.5, causUnder: 0.35, impPeriod: 32, impFirst: 6, impLen: 6 };

const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes, uCss;
uniform float uTh, uPh;
uniform vec4 uLay;   // horizon, edgeBase, qb (queue bottom), prow (player band top)
uniform vec4 uCam;   // D, F, cx, cy
uniform vec4 uCS;    // c, s, HB, sk
uniform vec2 uQ[4];  // board quad (css px)
uniform vec4 uImp;   // x, y, dt (s), on
uniform vec4 uFx;    // reduceFlash, anim (1 / 0.35 aiming), darken, desat
uniform float uCU;   // caustic gain under the board
#define TAU 6.28318530718
vec3 C(float r, float g, float b){ return vec3(r, g, b) / 255.0; }
float h11(float n){ return fract(sin(n * 127.1) * 43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
float vn1(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
float vn2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y); }
float fbm2(vec2 p){ return 0.5 * vn2(p) + 0.3 * vn2(p * 2.03 + 7.1) + 0.2 * vn2(p * 4.1 + 3.3); }
// classic tileable water caustic, time as integer multiples of th (seamless loop)
float caustic(vec2 uv, float th, float O[5], float M[5]){
  vec2 p = mod(uv * TAU, TAU) - 250.0, i = p; float c = 1.0, inten = 0.005;
  for (int n = 0; n < 5; n++){ float t = M[n] * th + O[n];
    i = p + vec2(cos(t - i.x) + sin(t + i.y), sin(t - i.y) + cos(t + i.x));
    c += 1.0 / length(vec2(p.x / (sin(i.x + t) / inten), p.y / (cos(i.y + t) / inten))); }
  c /= 5.0; c = 1.17 - pow(abs(c), 1.4); return pow(abs(c), 8.0); }
float edgeY(float x){ return uLay.y + (vn1(x / uCss.x * 17.0 + 3.0) - 0.5) * 14.0 * uCS.w; }
float quadSD(vec2 q){ float d = -1e9; for (int k = 0; k < 4; k++){ vec2 a = uQ[k], b = uQ[(k + 1) % 4], e = b - a, n = normalize(vec2(e.y, -e.x)); d = max(d, dot(q - a, n)); } return d; }
void main(){
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) * (uCss.x / uRes.x);
  float x = fc.x, y = fc.y, W = uCss.x, H = uCss.y, th = uTh, ph = uPh, sk = uCS.w, fx = 640.0 / W, xs = x * fx;
  float hz = uLay.x, e0 = uLay.y, ey = edgeY(x), rf = uFx.x, an = uFx.y;
  // board mask: 1 inside the board quad (feathered); the side of the quad sign depends on winding -> take abs-safe form
  float sd = quadSD(fc); float bm = 1.0 - smoothstep(-2.0, 12.0, sd);
  vec3 col;
  if (y < hz) {                                   // ---- sky
    float t = clamp(y / hz, 0.0, 1.0); col = mix(C(6., 8., 26.), C(28., 74., 108.), pow(t, 1.6));
    float aurY = hz - max(26.0, (hz - uLay.z) * 0.62);
    float cy = aurY + (10.0 * sin(xs * 0.011 + th) + 6.0 * sin(xs * 0.027 - 2.0 * th + 1.3)) * sk, dy = y - cy;
    float band = dy > 0.0 ? exp(-pow(dy / (5.0 * max(sk, 0.6)), 2.0)) : exp(-pow(dy / (26.0 * sk), 2.0));
    float streak = 0.45 + 0.55 * vn1((xs + 8.0 * sin(th)) / 4.7), env = 0.55 + 0.45 * sin(xs * 0.007 + th + 0.6);
    float aur = band * streak * env * smoothstep(0.0, 50.0, x) * smoothstep(W, W - 50.0, x) * 0.68;
    float top = exp(-pow((dy + 24.0 * sk) / (12.0 * sk), 2.0)) * env * 0.14;
    col += aur * C(60., 230., 170.) + top * C(120., 80., 220.);
    vec2 id = floor(fc / 9.0); float r = h21(id);
    if (r > 0.9) { vec2 sp = id * 9.0 + h22(id) * 9.0; float b = (r - 0.9) * 10.0, tw = rf > 0.5 ? 0.75 : 0.55 + 0.45 * sin(2.0 * th * floor(1.0 + h11(r) * 3.0) + r * 40.0);
      col = max(col, vec3(b * tw * smoothstep(1.2, 0.3, length(fc - sp)))); }
  } else if (y < ey) {                            // ---- sea
    float near = clamp((y - hz) / max(e0 - hz, 1.0), 0.0, 1.0);
    float d = max(y - hz, 1.0) * 50.0 / max(e0 - hz, 6.0), wz = 46.0 / d, wx = (x - W * 0.5) * fx / d * 0.62;
    col = mix(C(18., 52., 84.), C(10., 34., 66.), near);
    float swell = sin(wz * 22.0 + wx * 0.8 + 6.0 * th) * 0.6 + sin(wz * 41.0 - wx * 1.7 + 10.0 * th + 1.1) * 0.4;
    float chop = sin(wx * 9.0 + wz * 30.0 - 4.0 * th) * sin(wx * 5.3 - wz * 21.0 + 8.0 * th);
    col += smoothstep(0.55, 0.95, swell + chop * 0.25) * C(70., 150., 180.) * 0.55 * mix(1.0, an, 0.5);
    float spk = smoothstep(0.92, 1.0, swell + chop * 0.35) * (rf > 0.5 ? 0.8 : 0.6 + 0.4 * sin(xs * 1.7 + 8.0 * th));
    col += spk * C(200., 245., 255.) * 0.6 * an;
    col = mix(col, C(40., 90., 120.), exp(-(y - hz) / 5.0) * 0.7);
  } else {                                        // ---- ice field (ground plane of the board camera at the cube bottoms)
    float c = uCS.x, s = uCS.y, h = uCS.z, a = (y - uCam.w) / uCam.y;
    float Z = (a * (uCam.x - h * s) + h * c) / (s + a * c), w = uCam.x - h * s - Z * c, X = (x - uCam.z) * w / uCam.y;
    vec2 g = vec2(X, Z);
    float near = smoothstep(e0 - 10.0, e0 + 0.4 * (H - e0), y);
    // impact ripples (screen space, squashed), never under the board
    float rh = 0.0, rl = 0.0;
    if (uImp.w > 0.5) { vec2 dv = (fc - uImp.xy) * vec2(1.0, 2.2); float dist = length(dv);
      for (int k = 0; k < 3; k++) { float tk = uImp.z - float(k) * 0.35; if (tk <= 0.0) continue;
        float R = 6.0 + tk * 60.0, fade = exp(-tk * 0.9) * (1.0 - smoothstep(2.4, 3.4, uImp.z)), ring = exp(-pow((dist - R) / (4.0 + tk * 6.0), 2.0));
        rh += sin((dist - R) * 0.45) * ring * fade; rl += ring * fade; }
      rh *= 1.0 - bm; rl *= 1.0 - bm; }
    vec2 uv = g * 0.55 + vec2(rh * 0.03);
    float O1[5] = float[5](23.0, 11.0, 5.0, 2.0, 7.0), M1[5] = float[5](1.0, -1.0, 2.0, 1.0, -2.0);
    float O2[5] = float[5](3.0, 17.0, 9.0, 4.0, 1.0), M2[5] = float[5](-1.0, 1.0, 1.0, -2.0, 2.0);
    float c1 = caustic(uv + vec2(ph, 0.0), th, O1, M1), c2 = caustic(uv * 0.6 + 0.37 - vec2(0.0, ph), th, O2, M2);
    float caus = clamp(c1 * 0.7 + c2 * 0.5, 0.0, 1.6) * smoothstep(e0 + 2.0, e0 + 40.0, y) * mix(1.0, uCU, bm) * mix(1.0, an, 0.65);
    vec3 water = mix(C(4., 22., 52.), C(8., 52., 104.), near);
    float flow = 0.5 + 0.5 * sin(X * 1.2 + Z * 2.0 + th);
    water = water * (0.85 + 0.25 * flow) + caus * C(120., 225., 255.);
    water += clamp(rl, 0.0, 1.2) * C(90., 210., 255.) * 0.32 + max(rh, 0.0) * C(180., 245., 255.) * 0.30;
    float fres = 1.0 - near, thick = fbm2(g * 0.9), frost = fbm2(g * 0.6 + 11.0);
    float al = 0.10 + 0.16 * thick + 0.62 * pow(fres, 2.2), snow = smoothstep(0.60, 0.82, frost); al = clamp(al + snow * 0.32, 0.0, 0.95);
    vec3 ic = mix(C(150., 205., 230.), C(205., 232., 245.), fres) + snow * C(40., 25., 15.);
    col = water * (1.0 - al) + ic * al;
    // old cracks: Voronoi F2 - F1, about one screen pixel wide
    vec2 q = g * 0.8, qi = floor(q); float f1 = 9.0, f2 = 9.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 cc = qi + vec2(i, j); float dd = length(q - cc - h22(cc)); if (dd < f1) { f2 = f1; f1 = dd; } else if (dd < f2) f2 = dd; }
    float fv = f2 - f1, crack = exp(-pow(fv / (fwidth(fv) * 1.4 + 1e-4), 2.0)) * (0.4 + 0.6 * vn2(g * 1.7));
    col += crack * C(150., 200., 220.) * 0.22 + clamp(rh, 0.0, 1.0) * C(150., 235., 255.) * 0.22;
    col += exp(-pow((xs - 140.0 - 360.0 * (0.5 + 0.5 * sin(th))) / 160.0, 2.0)) * near * 0.08 * an;
  }
  // ice-field edge: rim + surf foam
  float rim = exp(-pow((y - ey) / 1.2, 2.0)); col += rim * C(170., 225., 245.) * 0.5;
  float wph = fract((4.0 * th + xs * 0.021 + sin(xs * 0.05) * 1.2) / TAU), surge = exp(-wph / 0.18) + exp(-(1.0 - wph) / 0.05) * 0.4;
  float above = ey - y, hgt = (3.0 + 12.0 * surge) * max(sk, 0.5);
  float foamSea = smoothstep(hgt, 0.0, above) * step(-1.0, above) * step(above, hgt + 1.0), spill = smoothstep(6.0 * surge + 1.0, 0.0, -above) * step(above, 0.0);
  float tex = 0.6 + 0.4 * sin(xs * 0.9 + y * 1.7 + 6.0 * th) * sin(xs * 0.37 - 3.0 * th);
  col = mix(col, C(235., 250., 255.), clamp(foamSea * (0.45 + 0.55 * tex) + spill * 0.7 * surge, 0.0, 1.0) * 0.9 * mix(1.0, an, 0.5));
  // under the board: darker + less saturated (range highlight / danger row / enemies stay clear)
  float lum = dot(col, vec3(0.299, 0.587, 0.114)); col = mix(col, mix(col, vec3(lum), uFx.w) * (1.0 - uFx.z), bm);
  // calm HUD bands (as the baked backdrops): top bar / queue, player row + hand
  float tb = uLay.z + 30.0; if (y < tb) { float k = y / tb; col *= 1.0 - (k < 0.6 ? mix(0.7, 0.15, k / 0.6) : mix(0.15, 0.0, (k - 0.6) / 0.4)); }
  if (y > uLay.w) { float k = (y - uLay.w) / (H - uLay.w); col *= 1.0 - (k < 0.3 ? mix(0.0, 0.3, k / 0.3) : mix(0.3, 0.7, (k - 0.3) / 0.7)); }
  float vig = 1.0 - 0.22 * (pow((x - W * 0.5) / (W * 0.5), 2.0) + pow((y - H * 0.55) / (H * 0.7), 2.0)); col *= clamp(vig, 0.6, 1.0);
  o = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const nrm = (r) => { let u = 0; for (let i = 0; i < 6; i++) u += r(); return (u - 3) / 1; };

export function makeIce5(L, scale = ICE5.scale) {
  const dpr = G.Canvas.px(), cv = document.createElement('canvas'); cv.width = Math.round(L.W * dpr * scale); cv.height = Math.round(L.H * dpr * scale);
  const gl = cv.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
  const t0 = performance.now();
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  gl.useProgram(pr); const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; for (const n of ['uRes', 'uCss', 'uTh', 'uPh', 'uLay', 'uCam', 'uCS', 'uQ', 'uImp', 'uFx', 'uCU']) U[n] = gl.getUniformLocation(pr, n);
  // layout
  const P = (u, v, h) => G.Layout.pt(L, u, v, h), COLS = L.board.cols, ROWS = L.board.rows, geo = boardGeo(L, 'metal'), k = L.cam;
  const qb = L.queue.y + L.queue.h, bt = P(COLS / 2, -0.25, 0).y, strip = Math.max(8, bt - qb), sk = Math.max(0.45, Math.min(1, strip / 120));
  const edge = bt - Math.max(5, strip * 0.18), hz = edge - Math.max(14, (edge - qb) * 0.42), prow = L.player.y - 50;
  const quad = [P(-0.12, -0.12, 0), P(COLS + 0.12, -0.12, 0), P(COLS + 0.12, ROWS + 0.1, 0), P(-0.12, ROWS + 0.1, 0)];
  gl.uniform2f(U.uRes, cv.width, cv.height); gl.uniform2f(U.uCss, L.W, L.H); gl.uniform4f(U.uLay, hz, edge, qb, prow);
  gl.uniform4f(U.uCam, k.D, k.F, k.cx, k.cy); gl.uniform4f(U.uCS, k.c, k.s, geo.HB, sk);
  gl.uniform2fv(U.uQ, new Float32Array(quad.flatMap((q) => [q.x, q.y]))); gl.uniform1f(U.uCU, ICE5.causUnder);
  gl.viewport(0, 0, cv.width, cv.height);
  const compileMs = performance.now() - t0;
  // ---- 2D overlay objects (Opus layout, mapped into the strip)
  const r = rng(11), fxk = L.W / 640, Hs = edge - hz;
  const bergs = [[0.11, 90, 20], [0.3, 50, 11], [0.71, 120, 26], [0.92, 60, 14]].map(([cx, wd, ht]) => { const X = cx * L.W, w = wd * fxk * 1.25, pts = [[X - w / 2, hz + 1]]; for (let i = 1; i < 6; i++) pts.push([X - w / 2 + w * i / 6, hz - Math.max(2, ht * sk * (1 - Math.abs(i / 6 - 0.5) * 1.4) * (0.7 + r() * 0.45))]); pts.push([X + w / 2, hz + 1]); return pts; });
  const floes = [[0.17, 0.32, 16], [0.39, 0.2, 9], [0.56, 0.48, 22], [0.81, 0.28, 13], [0.94, 0.56, 18], [0.06, 0.64, 12]].map(([fx, fy, size]) => {
    const s = size * fxk * 1.3 * Math.max(sk, 0.55), angs = Array.from({ length: 7 }, () => r() * 6.283).sort((a, b) => a - b);
    return { x: fx * L.W, y: hz + fy * Hs, s, ph: r() * 6.283, pts: angs.map((a) => { const q = 0.7 + r() * 0.3; return [Math.cos(a) * q * s, Math.sin(a) * q * s * 0.32]; }) }; });
  const sites = [0.09, 0.27, 0.47, 0.64, 0.83, 0.96].map((fx) => ({ x: fx * L.W, edge: true, sc: Math.max(sk, 0.5) })).concat(floes.map((f) => ({ x: f.x - f.s * 0.6, f, sc: f.s / 24 })));
  for (const s of sites) { s.p = Array.from({ length: 10 }, () => [nrm(r) * 14 * s.sc * fxk * 1.3, -(28 + r() * 27) * s.sc * fxk * 1.3, (1 + r() * 1.2) * Math.max(s.sc, 0.6) * fxk * 1.3]); }
  const edgeAt = (x) => { const f = x / L.W * 17 + 3, i = Math.floor(f), t = f - i, h = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); }, sm = t * t * (3 - 2 * t); return edge + ((h(i) * (1 - sm) + h(i + 1) * sm) - 0.5) * 14 * sk; };
  // impact cracks (screen px, squashed), grown from the impact point; drawn clipped OUT of the board
  const cracks = []; { const grow = (x, y, ang, len, s0, wd, dep) => { const st = 6; while (len > 0) { ang += nrm(r) * 0.1 + (r() < 0.22 ? (r() < 0.5 ? -1 : 1) * (0.3 + r() * 0.3) : 0);
        const nx = x + Math.cos(ang) * st, ny = y + Math.sin(ang) * st * 0.45; cracks.push([x, y, nx, ny, s0, wd]); s0 += st; x = nx; y = ny; len -= st; wd = Math.max(wd * 0.94, 0.7);
        if (dep < 2 && r() < 0.1) grow(x, y, ang + (r() < 0.5 ? -1 : 1) * (0.5 + r() * 0.5), len * 0.5, s0, wd * 0.7, dep + 1); } };
    for (let i = 0; i < 7; i++) grow(0, 0, 6.283 * i / 7 + (r() - 0.5) * 0.6, (85 + r() * 65) * Math.max(sk, 0.6), 0, 2.4, 0); }
  const crackMax = Math.max(...cracks.map((c) => c[4])) + 6;
  const shards = Array.from({ length: 14 }, () => ({ vx: nrm(r) * 45, vy: -(40 + r() * 80), sz: 1.5 + r() * 2.5, rot: r() * 6.283, spin: nrm(r) * 8 }));
  const impPts = [P(-0.38, -0.55, 0), P(COLS + 0.38, -0.55, 0)];
  const clipOutBoard = (g) => { g.beginPath(); g.rect(0, edge - 2, L.W, L.H); const e = [P(-0.16, -0.16, 0), P(COLS + 0.16, -0.16, 0), P(COLS + 0.16, ROWS + 0.12, 0), P(-0.16, ROWS + 0.12, 0)]; g.moveTo(e[0].x, e[0].y); for (const q of e.slice(1)) g.lineTo(q.x, q.y); g.closePath(); g.clip('evenodd'); };

  function overlay(g, t, th, st, imp) {
    const an = st.anim;
    g.save();
    for (const pts of bergs) { g.beginPath(); pts.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fillStyle = 'rgba(150,195,215,0.92)'; g.fill(); g.beginPath(); pts.slice(1, -1).forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.strokeStyle = 'rgba(215,240,250,1)'; g.lineWidth = 0.8; g.stroke(); }
    for (const f of floes) { const bob = 1.6 * Math.sin(6 * th + f.ph) * (f.s / 18) * an, cx = f.x, cy = f.y + bob;
      g.beginPath(); f.pts.forEach(([x, y], i) => i ? g.lineTo(cx + x, cy + y + f.s * 0.18) : g.moveTo(cx + x, cy + y + f.s * 0.18)); g.closePath(); g.fillStyle = '#3c7896'; g.fill();
      g.beginPath(); f.pts.forEach(([x, y], i) => i ? g.lineTo(cx + x, cy + y) : g.moveTo(cx + x, cy + y)); g.closePath(); g.fillStyle = '#cdebf8'; g.fill();
      const wl = 0.5 + 0.5 * Math.sin(6 * th + f.ph + 1); g.strokeStyle = `rgba(220,245,255,${((90 + 110 * wl) / 255 * an).toFixed(3)})`; g.lineWidth = 0.7; g.beginPath(); g.ellipse(cx, cy + f.s * 0.28, f.s * 1.05, f.s * 0.14, 0, 0, 7); g.stroke(); }
    g.fillStyle = 'rgb(230,248,255)';
    for (const s of sites) { let p, ox, oy; if (s.f) { p = ((6 * th + s.f.ph + 2.4) / 6.283) % 1; ox = s.x; oy = s.f.y + 1.6 * Math.sin(6 * th + s.f.ph) * (s.f.s / 18); } else { p = ((4 * th + s.x * (640 / L.W) * 0.021 + Math.sin(s.x * (640 / L.W) * 0.05) * 1.2) / 6.283) % 1; ox = s.x; oy = edgeAt(s.x) - 1; }
      if (p >= 0.33) continue; const tau = p * 1.6, a = (1 - p / 0.33) * an;
      for (const [vx, vy, rr] of s.p) { const x = ox + vx * tau, y = oy + vy * tau + 0.5 * 160 * fxk * 1.3 * tau * tau * s.sc; if (y > oy + 2) continue; g.globalAlpha = 0.86 * a; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill(); } }
    g.globalAlpha = 1;
    // impact (margins / strip only)
    if (imp) { const { x: ix, y: iy } = imp.p, dt = imp.dt; g.save(); clipOutBoard(g);
      const reveal = Math.pow(Math.min(dt / 0.25, 1), 0.6) * crackMax, ca = 1 - Math.min(1, Math.max(0, (dt - 2.6) / 2.6)), pulse = st.rf ? 1 : 0.8 + 0.2 * Math.sin(dt * 9);
      if (ca > 0) { g.lineCap = 'round';
        const path = (wk) => { g.beginPath(); for (const [x0, y0, x1, y1, s0, wd] of cracks) { if (s0 > reveal) continue; const fr = Math.min((reveal - s0) / 6, 1); g.moveTo(ix + x0, iy + y0); g.lineTo(ix + x0 + (x1 - x0) * fr, iy + y0 + (y1 - y0) * fr); } };
        g.globalCompositeOperation = 'lighter'; path(); g.strokeStyle = `rgba(30,150,230,${(0.35 * ca * an).toFixed(3)})`; g.lineWidth = 5; g.stroke(); g.strokeStyle = `rgba(60,200,255,${(0.5 * ca * pulse * an).toFixed(3)})`; g.lineWidth = 2.4; g.stroke();
        g.globalCompositeOperation = 'source-over'; g.strokeStyle = `rgba(170,240,255,${(0.95 * ca * pulse).toFixed(3)})`; g.lineWidth = 0.9; g.stroke();
        const heal = 1 - ca; if (heal > 0.02) { g.strokeStyle = `rgba(200,230,245,${(0.5 * heal * ca * 2).toFixed(3)})`; g.lineWidth = 1.2; g.stroke(); } }
      if (dt < 0.65) { const tt = dt * 1.0, a = 1 - dt / 0.65; g.fillStyle = `rgba(230,248,255,${a.toFixed(3)})`;
        for (const s of shards) { const x = ix + s.vx * tt, y = iy + s.vy * tt + 0.5 * 260 * tt * tt, an2 = s.rot + s.spin * tt; g.beginPath(); for (let q = 0; q < 3; q++) { const px = x + Math.cos(an2 + q * 2.1) * s.sz, py = y + Math.sin(an2 + q * 2.1) * s.sz * 0.8; q ? g.lineTo(px, py) : g.moveTo(px, py); } g.fill(); } }
      if (!st.rf && dt < 0.25) { const fl = Math.pow(1 - dt / 0.25, 2), gr = g.createRadialGradient(ix, iy, 0, ix, iy, 40); gr.addColorStop(0, `rgba(200,245,255,${(0.8 * fl).toFixed(3)})`); gr.addColorStop(1, 'rgba(200,245,255,0)');
        g.globalCompositeOperation = 'lighter'; g.save(); g.translate(ix, iy); g.scale(1, 0.5); g.translate(-ix, -iy); g.fillStyle = gr; g.fillRect(ix - 40, iy - 40, 80, 80); g.restore(); }
      g.restore(); }
    g.restore();
  }
  // st: { anim (1 | 0.35 while aiming), rf }, t: seconds (frozen by the caller while aiming)
  function draw(g, t, st) {
    const a = performance.now(), ph = ((t % ICE5.P) + ICE5.P) % ICE5.P / ICE5.P, th = 6.283185307 * ph;
    const k2 = t - ICE5.impFirst - (ICE5.impOff || 0), n = Math.floor(k2 / ICE5.impPeriod), dt = k2 - n * ICE5.impPeriod, imp = k2 >= 0 && dt < ICE5.impLen ? { p: impPts[((n % 2) + 2) % 2], dt } : null;
    gl.uniform1f(U.uTh, th); gl.uniform1f(U.uPh, ph); gl.uniform4f(U.uFx, st.rf ? 1 : 0, st.anim, ICE5.darken, ICE5.desat);
    gl.uniform4f(U.uImp, imp ? imp.p.x : 0, imp ? imp.p.y : 0, imp ? imp.dt : 0, imp ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    g.drawImage(cv, 0, 0, L.W, L.H);
    overlay(g, t, th, st, imp);
    return performance.now() - a;
  }
  // GPU-inclusive timing: draw + a 1-pixel readback (waits for the GPU) per frame
  function bench(n = 90) { const px = new Uint8Array(4), ms = []; for (let i = 0; i < n; i++) { const a = performance.now(); gl.uniform1f(U.uTh, i * 0.05); gl.uniform1f(U.uPh, (i * 0.008) % 1); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - a); }
    ms.sort((x, y) => x - y);
    // sync overhead: same draw + readback, scissored to one pixel
    gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, 1, 1); const ov = []; for (let i = 0; i < n; i++) { const a = performance.now(); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ov.push(performance.now() - a); } gl.disable(gl.SCISSOR_TEST); ov.sort((x, y) => x - y);
    return { w: cv.width, h: cv.height, med: +ms[n >> 1].toFixed(3), p95: +ms[Math.floor(n * 0.95)].toFixed(3), syncOverhead: +ov[n >> 1].toFixed(3), timerExt: !!gl.getExtension('EXT_disjoint_timer_query_webgl2') }; }
  // true GPU time with EXT_disjoint_timer_query_webgl2 (one query per draw, results read back asynchronously)
  async function benchGpu(n = 120) { const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); if (!ext) return null; const qs = [];
    for (let i = 0; i < n; i++) { const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); gl.uniform1f(U.uTh, i * 0.05); gl.uniform1f(U.uPh, (i * 0.008) % 1); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.endQuery(ext.TIME_ELAPSED_EXT); qs.push(q); gl.flush(); if (i % 4 === 3) await new Promise((r) => setTimeout(r, 16)); }
    const ms = []; for (const q of qs) { let k = 0; while (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE) && k++ < 200) await new Promise((r) => setTimeout(r, 5)); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) ms.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); }
    ms.sort((a, b) => a - b); return ms.length ? { n: ms.length, med: +ms[ms.length >> 1].toFixed(3), p95: +ms[Math.floor(ms.length * 0.95)].toFixed(3) } : null; }
  const dbg = gl.getExtension('WEBGL_debug_renderer_info'), gpu = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  return { LW: [L.W, L.H], draw, bench, benchGpu, cv, compileMs, gpu, layout: { qb, bt, edge, hz, sk }, dispose() { const e = gl.getExtension('WEBGL_lose_context'); if (e) e.loseContext(); cv.width = cv.height = 0; } };
}
