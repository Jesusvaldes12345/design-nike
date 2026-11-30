// Procedural Gaussian-splat model of the Nike Air Force 1 Mid '07 GORE-TEX Vibram, Black/Smoke Grey/Black
// (IO1875-001), built from the rear three-quarter product shot. Demo use.
// Same method as make_shoe.mjs: an SDF of the shoe, sampled into flat surface splats, colours baked.
// Units: shoe length = 1. Model space: x heel 0 → toe 1, y up, z across (+z = lateral).
// Usage: node make_af1.mjs [out.ply]      (also prints hotspot positions for hotspots.config.js)
//        UNLIT=1 node make_af1.mjs af1_unlit.ply   (no baked lighting, for blender_af1.py)
//        LAYERS=layers node make_af1.mjs           (also one .ply per shoe part + manifest.json, for landing.html)
import { writeFileSync, mkdirSync } from 'node:fs';

const OUT = process.argv[2] || 'handheld.ply';
// UNLIT=1 skips the baked lighting: plain material colours, for Blender or any renderer that lights it itself
const UNLIT = !!process.env.UNLIT;
// LAYERS=<dir> also writes each part (outsole, midsole, upper, …) as its own .ply in <dir>, same coordinates
const LAYERS = process.env.LAYERS || '';
const SPACING = 0.0027;

/* ================================================================ helpers */
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const mixc = (a, b, t) => [0, 1, 2].map((i) => mix(a[i], b[i], t));
const mul = (c, k) => c.map((v) => v * k);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const frac = (v) => v - Math.floor(v);
const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; };
const smax = (a, b, k) => -smin(-a, -b, k);
const ell2 = (px, pz, rx, rz) => { const k0 = Math.hypot(px / rx, pz / rz), k1 = Math.hypot(px / (rx * rx), pz / (rz * rz)); return k1 === 0 ? -Math.min(rx, rz) : k0 * (k0 - 1) / k1; };
const pwl = (pts) => (x) => {
  if (x <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0); }
  return pts[pts.length - 1][1];
};
const hash = (x, y, z) => frac(Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453);
function vnoise(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  let r = 0;
  for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) for (let dz = 0; dz < 2; dz++)
    r += hash(xi + dx, yi + dy, zi + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  return r;
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);

/* ================================================================ profiles (measured off the photo) */
// upper silhouette: padded mid collar, tongue, throat, low rounded toe box
const T = pwl([[0, 0.43], [0.08, 0.448], [0.27, 0.468], [0.315, 0.505], [0.37, 0.495], [0.45, 0.40], [0.67, 0.252], [0.77, 0.224], [0.88, 0.19], [0.96, 0.152], [1.0, 0.118]]);
const dome = pwl([[0, 0], [0.33, 0], [0.40, 0.02], [0.67, 0.045], [0.82, 0.07], [1.0, 0.07]]);
// the AF1 cupsole: tall, flat, nearly constant height
const soleTop = pwl([[0, 0.128], [0.2, 0.124], [0.6, 0.12], [0.88, 0.12], [1.0, 0.114]]);
const soleBot = (x) => x > 0.8 ? 0.032 * ((x - 0.8) / 0.2) ** 2 : 0;          // toe spring
const TREAD_H = 0.036;                                                          // serrated bottom band
const GROOVE_Y = (x) => soleTop(x) - 0.03;                                       // stitched groove on the sidewall
// ankle strap centreline: low at the heel side, rising over the tongue
const strapY = (x) => mix(0.305, 0.425, sstep(0.05, 0.38, x));
const STRAP_HALF = 0.026, STRAP_X0 = 0.07, STRAP_X1 = 0.43;

/* ================================================================ SDF */
const foot = (x, z) => smin(ell2(x - 0.17, z, 0.17, 0.126), ell2(x - 0.635, z - 0.01, 0.365, 0.176), 0.1);
const zScale = (y) => 1 - 0.34 * sstep(0.15, 0.42, y);
const footAt = (x, y, z) => { const s = zScale(y); return foot(x, z / s) * s; };
const topAt = (x, z) => T(x) - dome(x) * (z / 0.17) ** 2;

// swoosh on each side panel, in side-view (x, y): tip at the heel under the strap, hook at the midfoot
// outline traced off the photo (x, y): sharp tip at the heel, broad belly, rounded check at the front
const SWOOSH = [
  [0.205, 0.352],                                                    // tip, tucked under the strap
  [0.30, 0.302], [0.40, 0.258], [0.48, 0.232], [0.535, 0.218],       // upper edge
  [0.562, 0.214],                                                    // notch of the check
  [0.585, 0.232], [0.603, 0.256],                                    // front flick
  [0.618, 0.236], [0.62, 0.205], [0.608, 0.178],                     // front of the check
  [0.585, 0.16], [0.55, 0.151], [0.50, 0.153],                       // rounded bottom
  [0.42, 0.172], [0.34, 0.208], [0.27, 0.262], [0.225, 0.318],       // lower edge back to the tip
];
function swoosh(x, y) {
  if (x < 0.2 || x > 0.625 || y < 0.145 || y > 0.36) return false;
  let inside = false;
  for (let i = 0, j = SWOOSH.length - 1; i < SWOOSH.length; j = i++) {
    const [xi, yi] = SWOOSH[i], [xj, yj] = SWOOSH[j];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function swooshEdge(x, y) {   // ~stitch line just inside the outline
  const e = 0.006;
  return swoosh(x, y) && !(swoosh(x + e, y) && swoosh(x - e, y) && swoosh(x, y + e) && swoosh(x, y - e));
}

function parts(x, y, z) {
  // cupsole with a serrated tread band at the bottom
  const ang = Math.atan2(z, (x - 0.5) * 0.62);
  const teeth = 0.0028 * (0.5 + 0.5 * Math.sin(ang * 150)) * (1 - sstep(TREAD_H - 0.006, TREAD_H, y));
  const groove = 0.0022 * (1 - sstep(0, 0.004, Math.abs(y - GROOVE_Y(x))));
  const sole = smax(foot(x, z) - 0.017 - teeth + groove, Math.max(soleBot(x) - y, y - soleTop(x)), 0.01);

  const fp = footAt(x, y, z);
  let outer = smax(fp, y - topAt(x, z), 0.04);
  outer = Math.max(outer, soleTop(x) - 0.012 - y);
  // slightly raised swoosh and heel tab
  if (Math.abs(z) > 0.04 && swoosh(x, y)) outer -= 0.0025;
  if (x < 0.05 && Math.abs(z) < 0.034 && y > 0.16) outer -= 0.005;
  const cav = smax(smax(fp + 0.022, 0.32 - y, 0.02), x - 0.34, 0.03);  // thick padded collar
  let upper = smax(outer, -cav, 0.016);
  // velcro ankle strap wrapped around the collar
  const strap = smax(smax(outer - 0.009, Math.abs(y - strapY(x)) - STRAP_HALF, 0.004), Math.max(STRAP_X0 - x, x - STRAP_X1), 0.01);
  upper = smin(upper, strap, 0.003);
  return { sole, upper, outer, cav, strap };
}
const sdf = (x, y, z) => { const p = parts(x, y, z); return smin(p.sole, p.upper, 0.005); };
function grad(x, y, z, d0) {
  const e = 5e-4;
  const gx = sdf(x + e, y, z) - d0, gy = sdf(x, y + e, z) - d0, gz = sdf(x, y, z + e) - d0;
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}

/* ================================================================ palette: all black, three materials */
const C = {
  nubuck: hex('#222223'),      // matte, slightly lifted so the baked light can model it
  leather: hex('#161617'),     // swoosh, strap, heel tab: smoother, with sheen
  sole: hex('#1b1b1c'), tread: hex('#111112'),
  stitch: hex('#3a3a3c'), lining: hex('#151515'), perf: hex('#0b0b0b'),
  lace: hex('#1a1a1b'), metal: hex('#5c5c60'),
};
const SHEEN = new Map();       // splat index → extra specular for smooth leather

/* ================================================================ eyelets / lacing */
const EYE_N = 7, EYE_A = 0.44, EYE_B = 0.675;
const eyelets = [];
for (let i = 0; i < EYE_N; i++) {
  const x = mix(EYE_A, EYE_B, i / (EYE_N - 1));
  const zc = mix(0.066, 0.054, i / (EYE_N - 1));
  eyelets.push({ x, z: zc, y: topAt(x, zc) });
}

/* ================================================================ surface colour → [rgb, sheen] */
function shade(x, y, z, n) {
  const p = parts(x, y, z);
  const fine = vnoise(x * 420, y * 420, z * 420);
  const nz = vnoise(x * 90, y * 90, z * 90);

  if (p.sole < p.upper) {
    if (n[1] < -0.55 || y < soleBot(x) + 0.002) {
      // outsole: concentric pivot circle under the forefoot, herringbone elsewhere
      const r = Math.hypot(x - 0.72, z * 1.1);
      const ring = r < 0.09 ? frac(r * 90) < 0.45 : frac(x * 70 + Math.abs(frac(z * 14) - 0.5) * 2) < 0.45;
      return [mul(ring ? C.tread : C.sole, 0.9 + 0.15 * fine), 0];
    }
    if (Math.abs(y - GROOVE_Y(x)) < 0.0035) return [mul(C.tread, 0.8), 0];
    if (y < TREAD_H) return [mul(C.tread, 0.85 + 0.2 * fine), 0.02];
    return [mul(C.sole, 0.94 + 0.08 * nz), 0.05];
  }
  if (-p.cav >= p.outer - 0.003 && p.strap > p.upper + 0.001) return [mul(C.lining, 0.9 + 0.15 * fine), 0];

  // strap: smooth leather, stitched edges, hook-and-loop end on the lateral side
  if (p.strap <= p.upper + 0.0008) {
    const edge = Math.abs(Math.abs(y - strapY(x)) - (STRAP_HALF - 0.005)) < 0.0018;
    if (edge) return [C.stitch, 0];
    return [mul(C.leather, 0.95 + 0.08 * nz), 0.16];
  }
  // heel tab
  if (x < 0.05 && Math.abs(z) < 0.034 && y > 0.16) {
    if (Math.abs(Math.abs(z) - 0.028) < 0.0018) return [C.stitch, 0];
    return [mul(C.leather, 0.96 + 0.06 * nz), 0.14];
  }
  // swoosh (both sides)
  if (Math.abs(z) > 0.04 && swoosh(x, y)) {
    if (swooshEdge(x, y)) return [mul(C.stitch, 0.85), 0];
    return [mul(C.leather, 0.92 + 0.1 * vnoise(x * 200, y * 200, z * 200)), 0.22];
  }
  // seams: toe cap, eyestay, heel counter, upper-to-sole stitch line
  const tb = topAt(x, 0);
  const seams = [
    Math.abs(x - (0.775 + 0.04 * (z / 0.17) ** 2)) < 0.0018 && y < tb - 0.004,                 // toe cap
    x > 0.4 && x < 0.7 && Math.abs(Math.abs(z) - 0.082) < 0.0016 && y > tb - 0.09,             // eyestay
    Math.abs(y - (0.16 + 2.2 * Math.max(0, 0.24 - x) ** 1.6)) < 0.0016 && x < 0.26 && Math.abs(z) > 0.03, // heel counter
    Math.abs(y - (soleTop(x) + 0.012)) < 0.0016,                                                // upper → sole
  ];
  if (seams.some(Boolean)) return [C.stitch, 0];
  if (eyelets.some((e) => Math.abs(Math.abs(z) - e.z) < 0.0055 && Math.abs(x - e.x) < 0.0055)) return [C.perf, 0];
  // perforated toe box
  if (x > 0.79 && y > tb - 0.05) {
    const u = frac(x * 75), v = frac(z * 75 + (Math.floor(x * 75) % 2) * 0.5);
    if ((u - 0.5) ** 2 + (v - 0.5) ** 2 < 0.06) return [C.perf, 0];
  }
  // matte nubuck with a fine nap
  return [mul(C.nubuck, 0.9 + 0.12 * fine + 0.05 * nz), 0.03];
}

/* ================================================================ which part a body splat belongs to (mirrors shade) */
function layerOf(x, y, z, n) {
  const p = parts(x, y, z);
  if (p.sole < p.upper) return (n[1] < -0.55 || y < soleBot(x) + 0.002 || y < TREAD_H) ? 'outsole' : 'midsole';
  if (-p.cav >= p.outer - 0.003 && p.strap > p.upper + 0.001) return 'lining';
  if (p.strap <= p.upper + 0.0008) return 'strap';
  if (Math.abs(z) > 0.04 && swoosh(x, y)) return z > 0 ? 'swoosh-lateral' : 'swoosh-medial';
  return 'upper';
}

/* ================================================================ sample the body surface */
const pts = [];   // [x,y,z, nx,ny,nz, r,g,b, scale, sheen, layer]
const seen = new Set();
function push(x, y, z, n, col, sheen, layer, s = SPACING) {
  const k = `${Math.round(x / SPACING)},${Math.round(y / SPACING)},${Math.round(z / SPACING)}`;
  if (seen.has(k)) return;
  seen.add(k);
  pts.push([x, y, z, n[0], n[1], n[2], col[0], col[1], col[2], s, sheen, layer]);
}
let rng = 88172645;
const rand = () => { rng ^= rng << 13; rng >>>= 0; rng ^= rng >>> 17; rng ^= rng << 5; rng >>>= 0; return rng / 4294967296; };
const CAND = 7_000_000;
for (let i = 0; i < CAND; i++) {
  let x = mix(-0.04, 1.04, rand()), y = mix(-0.01, 0.56, rand()), z = mix(-0.22, 0.22, rand());
  let d = sdf(x, y, z);
  if (Math.abs(d) > 0.05) continue;
  for (let it = 0; it < 7 && Math.abs(d) > 1.5e-4; it++) {
    const g = grad(x, y, z, d);
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    d = sdf(x, y, z);
  }
  if (Math.abs(d) > 5e-4) continue;
  const n = grad(x, y, z, d);
  const [col, sheen] = shade(x, y, z, n);
  push(x, y, z, n, col, sheen, layerOf(x, y, z, n));
}
console.log('body splats', pts.length);

/* ================================================================ tubes: laces, strap loop */
function tube(path, r, colorAt, sheen = 0.08, layer = 'laces') {
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i], b = path[i + 1];
    const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], L = Math.hypot(...t) || 1e-6;
    t[0] /= L; t[1] /= L; t[2] /= L;
    let u = Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    const vl = Math.hypot(...v); v = v.map((c) => c / vl);
    u = [v[1] * t[2] - v[2] * t[1], v[2] * t[0] - v[0] * t[2], v[0] * t[1] - v[1] * t[0]];
    const nL = Math.max(1, Math.ceil(L / (SPACING * 0.6)));
    const nA = Math.max(6, Math.ceil(2 * Math.PI * r / (SPACING * 0.6)));
    for (let s = 0; s <= nL; s++) {
      const f = s / nL;
      const c = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
      for (let k = 0; k < nA; k++) {
        const th = k / nA * Math.PI * 2;
        const n = [0, 1, 2].map((j) => u[j] * Math.cos(th) + v[j] * Math.sin(th));
        const p = [c[0] + n[0] * r, c[1] + n[1] * r, c[2] + n[2] * r];
        pts.push([...p, ...n, ...colorAt(p, n), Math.min(SPACING, r * 0.9), sheen, layer]);
      }
    }
  }
}
const laceCol = () => C.lace;
const lift = 0.007;
const onTop = (x, z) => [x, topAt(x, z) + lift, z];
function sideZ(x, y, sign, which = 'outer') {
  let z = 0;
  for (let i = 0; i < 600; i++) { z += 0.0005 * sign; if (parts(x, y, z)[which] > 0) return z; }
  return z;
}
// criss-cross flat laces, bar at the toe end; the top pair disappears under the strap
for (let i = 0; i < EYE_N - 1; i++) {
  const e0 = eyelets[i], e1 = eyelets[i + 1];
  for (const sgn of [1, -1]) {
    const path = [];
    for (let s = 0; s <= 12; s++) {
      const f = s / 12;
      const x = mix(e0.x, e1.x, f), z = mix(sgn * e0.z, -sgn * e1.z, f);
      const p = onTop(x, z); p[1] += 0.003 * Math.sin(Math.PI * f) * (sgn > 0 ? 1 : 0.4);
      path.push(p);
    }
    tube(path, 0.0055, laceCol);
  }
}
{ const e = eyelets[EYE_N - 1]; const path = []; for (let s = 0; s <= 10; s++) path.push(onTop(e.x, mix(-e.z, e.z, s / 10))); tube(path, 0.0055, laceCol); }

// strap keeper loop on each side, near the heel where the strap passes through
for (const sgn of [1, -1]) {
  const x0 = 0.24, x1 = 0.275, yc = strapY(0.257);
  const zA = sideZ(x0, yc, sgn, 'strap') + sgn * 0.006, zB = sideZ(x1, yc, sgn, 'strap') + sgn * 0.006;
  const y0 = yc - STRAP_HALF - 0.008, y1 = yc + STRAP_HALF + 0.008;
  tube([[x0, y0, zA], [x0, y1, zA], [x1, y1, zB], [x1, y0, zB], [x0, y0, zA]], 0.0045, () => C.leather, 0.15, 'strap');
}
// small metal dubrae on the top lace
{ const e = eyelets[0]; const p = onTop(e.x - 0.01, 0); tube([[p[0], p[1] + 0.004, -0.012], [p[0], p[1] + 0.004, 0.012]], 0.006, () => C.metal, 0.35); }
console.log('total splats', pts.length);

/* ================================================================ hotspot positions (file space) for hotspots.config.js */
{
  const toFile = (x, y, z) => [x - 0.5, -y, -z].map((v) => +v.toFixed(4));
  const nFile = (n) => [n[0], -n[1], -n[2]].map((v) => +v.toFixed(2));
  const surf = (x, y, sign, which) => { const z = sideZ(x, y, sign, which); const d = sdf(x, y, z); return { p: toFile(x, y, z), n: nFile(grad(x, y, z, d)) }; };
  const upper = surf(0.3, 0.255, -1, 'outer');
  const sole = surf(0.66, 0.02, -1, 'sole');
  const air = surf(0.15, 0.075, -1, 'sole');
  const tx = 0.86, ty = topAt(tx, 0);
  const membrane = { p: toFile(tx, ty, 0), n: nFile(grad(tx, ty, 0, sdf(tx, ty, 0))) };
  console.log('hotspots (file space):', JSON.stringify({ upper, membrane, air, sole }));
}

/* ================================================================ write PLY
   viewer space: toe on the left, upright → (0.5 - x, y, -z); file space is y-down because
   handheld's default orientation preset spins 180° about z: file = (x - 0.5, -y, -z) */
const props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const SH0 = 0.28209479177387814;
// studio light from the upper front, like the product shot, plus a soft fill
const L = (() => { const v = [0.3, 0.85, 0.45]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
const V = [0.35, 0.3, 0.88];
const Hh = (() => { const v = [L[0] + V[0], L[1] + V[1], L[2] + V[2]]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
function encode(p, body, i) {
  let [x, y, z, nx, ny, nz, r, g, b, s, sheen] = p;
  const fx = x - 0.5, fy = -y, fz = -z;
  const Nx = nx, Ny = -ny, Nz = -nz;
  // model-space shading; the viewer's camera sits on the -z side, so face light toward -z too
  // lit the same on both sides (the splat is seen from every angle); top light + side key
  const nd = Math.max(0, Math.abs(nx) * 0.25 + ny * L[1] + Math.abs(nz) * L[2]);
  const fill = 0.08 * Math.abs(nz) + 0.05 * Math.abs(nx);
  const lit = 0.34 + 1.25 * nd + fill;
  const spec = sheen * Math.pow(Math.max(0, Math.abs(nx) * Hh[0] + ny * Hh[1] + Math.abs(nz) * Hh[2]), 14);
  if (!UNLIT) { r = r * lit + spec; g = g * lit + spec; b = b * lit + spec; }
  let qw = 1 + Nz, qx = -Ny, qy = Nx, qz = 0;
  if (qw < 1e-6) { qw = 0; qx = 1; qy = 0; qz = 0; }
  const ql = Math.hypot(qw, qx, qy, qz);
  body.set([fx, fy, fz, Nx, Ny, Nz,
    (clamp(r, 0, 1) - 0.5) / SH0, (clamp(g, 0, 1) - 0.5) / SH0, (clamp(b, 0, 1) - 0.5) / SH0,
    6, Math.log(s * 0.95), Math.log(s * 0.95), Math.log(s * 0.22),
    qw / ql, qx / ql, qy / ql, qz / ql], i * props.length);
}
function writePly(file, list) {
  const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${list.length}\n${props.map((p) => `property float ${p}`).join('\n')}\nend_header\n`;
  const hb = Buffer.from(header, 'ascii');
  const body = new Float32Array(list.length * props.length);
  list.forEach((p, i) => encode(p, body, i));
  writeFileSync(file, Buffer.concat([hb, Buffer.from(body.buffer)]));
  console.log('wrote', file, list.length.toLocaleString(), 'splats', ((hb.length + body.byteLength) / 1e6).toFixed(1) + ' MB');
}
writePly(OUT, pts);

/* ================================================================ per-part files for the exploded view (file space, so they line up) */
if (LAYERS) {
  mkdirSync(LAYERS, { recursive: true });
  const groups = new Map();
  for (const p of pts) { if (!groups.has(p[11])) groups.set(p[11], []); groups.get(p[11]).push(p); }
  const manifest = { source: 'make_af1.mjs', space: 'file (x - 0.5, -y, -z); model x heel→toe, y up, +z lateral', parts: {} };
  for (const [id, list] of groups) {
    const file = `${id}.ply`;
    writePly(`${LAYERS}/${file}`, list);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity], sum = [0, 0, 0];
    for (const p of list) {
      const f = [p[0] - 0.5, -p[1], -p[2]];
      for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], f[k]); max[k] = Math.max(max[k], f[k]); sum[k] += f[k]; }
    }
    const r4 = (v) => +v.toFixed(4);
    manifest.parts[id] = { file, count: list.length, centroid: sum.map((v) => r4(v / list.length)), min: min.map(r4), max: max.map(r4) };
  }
  writeFileSync(`${LAYERS}/manifest.json`, JSON.stringify(manifest, null, 2) + '\n');
  console.log('wrote', `${LAYERS}/manifest.json`, [...groups.keys()].join(', '));
}
