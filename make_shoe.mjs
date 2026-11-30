// Procedural Gaussian-splat model of the Air Jordan 12 "Fireside" (light orewood / cacao wow),
// built from the side, top, back and outsole product shots. Demo use.
// Units: shoe length = 1. Model space: x heel 0 → toe 1, y up, z across (+z = lateral).
// Usage: node make_shoe.mjs [out.ply]   (default aj12.ply)
import { writeFileSync } from 'node:fs';

const OUT = process.argv[2] || 'aj12.ply';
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

/* ================================================================ 5×7 bitmap font for the heel print */
const FONT = {
  '2': [' ### ', '#   #', '    #', '   # ', '  #  ', ' #   ', '#####'],
  '3': ['#####', '   # ', '  #  ', '   # ', '    #', '#   #', ' ### '],
  J: ['  ###', '   # ', '   # ', '   # ', '   # ', '#  # ', ' ##  '],
  O: [' ### ', '#   #', '#   #', '#   #', '#   #', '#   #', ' ### '],
  R: ['#### ', '#   #', '#   #', '#### ', '# #  ', '#  # ', '#   #'],
  D: ['#### ', '#   #', '#   #', '#   #', '#   #', '#   #', '#### '],
  A: [' ### ', '#   #', '#   #', '#####', '#   #', '#   #', '#   #'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #', '#   #', '#   #'],
};
// (u, v) in glyph-pixel units from the text's top-left corner; v grows downward
function textHit(str, u, v, bold = 0) {
  for (let dv = -bold; dv <= bold; dv++) for (let du = -bold; du <= bold; du++) {
    const uu = Math.floor(u + du * 0.5), vv = Math.floor(v + dv * 0.5);
    if (vv < 0 || vv > 6 || uu < 0) continue;
    const ci = Math.floor(uu / 6), cx = uu % 6;
    if (ci >= str.length || cx > 4) continue;
    if (FONT[str[ci]][vv][cx] === '#') return true;
  }
  return false;
}

/* ================================================================ profiles (measured off the photos) */
const T = pwl([[0, 0.445], [0.10, 0.46], [0.30, 0.50], [0.335, 0.556], [0.375, 0.552], [0.50, 0.40], [0.66, 0.255], [0.75, 0.222], [0.86, 0.188], [0.95, 0.153], [1.0, 0.112]]);
const dome = pwl([[0, 0], [0.33, 0], [0.38, 0.02], [0.66, 0.045], [0.80, 0.07], [1.0, 0.07]]);
const soleTop = pwl([[0, 0.150], [0.10, 0.140], [0.30, 0.104], [0.40, 0.094], [0.80, 0.096], [0.90, 0.110], [1.0, 0.104]]);
const soleBot = (x) => x > 0.78 ? 0.04 * ((x - 0.78) / 0.22) ** 2 : 0;          // toe spring
// edge between the brown outsole and the white heel wedge: low at the heel, rising to meet the
// mudguard at about 45% of the length so the wedge tapers forward as a thin stripe
const wedgeBottom = (x) => x < 0.28 ? 0.05 + 0.01 * Math.sin(x * 34 + 1.4) : mix(0.058, soleTop(x) + 0.004, sstep(0.28, 0.47, x));

/* ================================================================ SDF */
const foot = (x, z) => smin(ell2(x - 0.17, z, 0.17, 0.122), ell2(x - 0.64, z - 0.012, 0.36, 0.172), 0.1);
const zScale = (y) => 1 - 0.36 * sstep(0.15, 0.42, y);
const footAt = (x, y, z) => { const s = zScale(y); return foot(x, z / s) * s; };
const topAt = (x, z) => T(x) - dome(x) * (z / 0.17) ** 2;

function parts(x, y, z) {
  const sole = smax(foot(x, z) - 0.012, Math.max(soleBot(x) - y, y - soleTop(x)), 0.012);
  const fp = footAt(x, y, z);
  let outer = smax(fp, y - topAt(x, z), 0.036);
  outer = Math.max(outer, soleTop(x) - 0.012 - y);
  // padded collar: a soft roll around the opening
  const cav = smax(smax(fp + 0.018, 0.33 - y, 0.02), x - 0.345, 0.025);
  const upper = smax(outer, -cav, 0.014);
  return { sole, upper, outer, cav };
}
const sdf = (x, y, z) => { const p = parts(x, y, z); return smin(p.sole, p.upper, 0.006); };
function grad(x, y, z, d0) {
  const e = 5e-4;
  const gx = sdf(x + e, y, z) - d0, gy = sdf(x, y + e, z) - d0, gz = sdf(x, y, z + e) - d0;
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
// half-width of the footprint at x (for mudguard wrap)
const HW = new Float32Array(1001);
for (let i = 0; i <= 1000; i++) { const x = i / 1000; let z = 0; while (z < 0.25 && foot(x, z) < 0) z += 0.0005; HW[i] = Math.max(z, 0.01); }
const halfWidth = (x) => HW[clamp(Math.round(x * 1000), 0, 1000)];

/* ================================================================ palette */
const C = {
  leather: hex('#ddd4cf'), seam: hex('#a69a94'),
  suede: hex('#6d4535'), suedeDark: hex('#4f3125'),
  sole: hex('#4a3427'), soleDark: hex('#33241b'), wedge: hex('#e6e1da'),
  lining: hex('#741526'), liningDark: hex('#4e0d18'),
  burgundy: hex('#6e1423'), patch: hex('#5a2f22'),
  pod: hex('#cfc8ba'), carbon: hex('#2e2629'), carbonHi: hex('#4a3a3f'),
  lace: hex('#e2d5cd'), eyelet: hex('#6b3d2c'),
  copper: hex('#7e4231'), copperHi: hex('#e0a184'),
};

/* ================================================================ eyelets / lace anchors */
const EYE_N = 9, EYE_A = 0.39, EYE_B = 0.665;
const eyelets = [];
for (let i = 0; i < EYE_N; i++) {
  const x = mix(EYE_A, EYE_B, i / (EYE_N - 1));
  const zc = mix(0.07, 0.056, i / (EYE_N - 1));
  eyelets.push({ x, z: zc, y: topAt(x, zc) });
}
const nearEyelet = (x, y, z) => eyelets.some((e) => Math.abs(Math.abs(z) - e.z) < 0.006 && Math.abs(x - e.x) < 0.006 && y > e.y - 0.02);

/* ================================================================ surface colour */
function outsole(x, z) {
  const fp = foot(x, z);
  const nz = vnoise(x * 120, 0, z * 120);
  if (fp > -0.024) return mul(C.sole, 0.9 + 0.12 * nz);                                  // brown rim
  const xc = x + 0.035 * (z / 0.15) ** 2;                                                // curved pod edges
  if (xc < 0.33 || xc > 0.63) {
    // herringbone traction pods
    const s = frac(x * 82 + Math.abs(frac(z * 16) - 0.5) * 2.4);
    const groove = s < 0.42;
    // pod edge lip
    const lip = Math.min(Math.abs(xc - 0.33), Math.abs(xc - 0.63)) < 0.008 || fp > -0.032;
    if (lip) return mul(C.pod, 0.8);
    return mul(C.pod, (groove ? 0.82 : 1) * (0.95 + 0.06 * nz));
  }
  // midfoot: brown chevron ribs over a dark carbon-weave plate
  const rib = frac(x * 20 - Math.abs(z) * 2.0) < 0.6;
  if (rib) return mul(C.sole, 0.95 + 0.1 * nz);
  const weave = (Math.floor(x * 260) + Math.floor(z * 260)) % 2 === 0;
  return mixc(C.carbon, C.carbonHi, (weave ? 0.6 : 0.15) + 0.2 * nz);
}

// brown heel counter tab rising at the back centre, carrying the "23"
function heelTab(x, y, z) {
  if (x > 0.08) return false;
  const az = Math.abs(z);
  return az < 0.072 && y < 0.165 + 0.045 * Math.sqrt(Math.max(0, 1 - (az / 0.072) ** 2));
}
function heelPrint(y, z) {
  // "23" centred on the back, glyph pixel = 0.0085
  const px = 0.0085, w = 11 * px, h = 7 * px;
  const u = (z + w / 2) / px, v = (0.152 - y) / px;
  return u >= 0 && v >= 0 && u < 11 && v < 7 && textHit('23', u, v);
}

function shade(x, y, z, n) {
  const p = parts(x, y, z);
  const nz = vnoise(x * 90, y * 90, z * 90);

  /* ---------- sole */
  if (p.sole < p.upper) {
    if (n[1] < -0.55 || y < soleBot(x) + 0.003) return outsole(x, z);
    if (heelTab(x, y, z) && n[0] < -0.25) {
      if (heelPrint(y, z)) return C.burgundy;
      return mul(C.sole, 0.92 + 0.1 * nz);
    }
    if (x < 0.47 && y > wedgeBottom(x)) return mul(C.wedge, 0.95 + 0.05 * nz);
    let col = C.sole;
    // vertical flex grooves under the arch
    if (x > 0.3 && x < 0.62 && y < 0.075) { const g = frac(x * 32); if (g < 0.16) col = mixc(col, C.soleDark, 0.75); }
    // pebbled wave lip on the forefoot sole
    const lipH = 0.026 + 0.012 * Math.sin(x * 22);
    const lip = soleTop(x) - y < lipH && x > 0.45;
    const k = lip ? 0.84 + 0.28 * vnoise(x * 260, y * 260, z * 260) : 0.92 + 0.12 * nz;
    return mul(col, k);
  }

  /* ---------- lining */
  if (-p.cav >= p.outer - 0.003) return mixc(C.liningDark, C.lining, 0.5 + 0.5 * nz);

  /* ---------- heel counter tab continues up into the upper */
  if (heelTab(x, y, z) && n[0] < -0.25) return heelPrint(y, z) ? C.burgundy : mul(C.sole, 0.92 + 0.1 * nz);

  /* ---------- back heel strip: JORDAN label + brown patch */
  if (x < 0.06 && n[0] < -0.5 && Math.abs(z) < 0.027 && y > 0.212) {
    const top = T(0) - 0.012;
    // brown square patch with a light mark
    if (y > top - 0.05 && y < top - 0.005 && Math.abs(z) < 0.021) {
      const mark = Math.abs(z) < 0.004 && y > top - 0.036 && y < top - 0.014;
      return mark ? C.leather : C.patch;
    }
    // framed label
    const ly0 = top - 0.06, ly1 = 0.218;
    if (y < ly0 && y > ly1) {
      if (Math.abs(Math.abs(z) - 0.022) < 0.0018 || Math.abs(y - ly0) < 0.0016 || Math.abs(y - ly1) < 0.0016) return C.burgundy;
      // JORDAN, rotated 90° clockwise: reads top → bottom, glyph tops face +z
      const px = 0.0045;
      const u = (ly0 - 0.006 - y) / px, v = (0.0158 - z) / px;
      if (Math.abs(z) < 0.017 && textHit('JORDAN', u, v)) return C.burgundy;
    }
    return mul(C.leather, 0.97);
  }

  /* ---------- suede mudguard: wraps the sides, leaves the toe top cream */
  const mg = pwl([[0.55, 0.236], [0.78, 0.198], [1.0, 0.118]])(x);
  const corner = ((x - 0.36) / 0.05) ** 2 + ((y - 0.186) / 0.05) ** 2 < 1;
  const sideReach = Math.abs(z) / halfWidth(x) > mix(0.62, 0.72, sstep(0.75, 1, x)) || y < topAt(x, 0) - 0.06;
  const inMud = y < mg && (x > 0.36 || (x > 0.312 && y < 0.186) || corner) && (x < 0.62 || sideReach);
  if (inMud) {
    const k = 0.88 + 0.2 * vnoise(x * 260, y * 260, z * 260);
    return mul(mixc(C.suedeDark, C.suede, sstep(soleTop(x), soleTop(x) + 0.03, y)), k);
  }

  /* ---------- tumbled leather, quilted panels */
  if (nearEyelet(x, y, z)) return C.eyelet;
  let col = C.leather;
  let k = 0.93 + 0.08 * vnoise(x * 150, y * 150, z * 150) + 0.03 * nz;
  if (y > soleTop(x) + 0.02 && Math.abs(z) > 0.035) {
    // radiating stitched panels on the quarter
    const ang = Math.atan2(y + 0.16, x - 0.24) * 180 / Math.PI;
    const f = frac(ang / 10.5);
    const sd = Math.min(f, 1 - f);
    if (x < 0.64) {
      k *= 0.93 + 0.09 * Math.sin(Math.PI * f);                                         // puffed panels
      if (sd < 0.028) col = mixc(col, C.seam, 0.65 * (1 - sd / 0.028));
    }
  }
  // vamp quilting: stitched bars across the toe top under the laces
  if (x > 0.62 && y > topAt(x, 0) - 0.05) {
    const f = frac(x * 16 + 0.3);
    k *= 0.95 + 0.06 * Math.sin(Math.PI * f);
    if (Math.min(f, 1 - f) < 0.05) col = mixc(col, C.seam, 0.5);
  }
  if (y > T(x) - 0.014 && x < 0.34) k *= 0.95;                                           // collar roll
  return mul(col, k);
}

/* ================================================================ sample the body surface */
const pts = [];   // [x,y,z, nx,ny,nz, r,g,b, scale]
const seen = new Set();
function push(x, y, z, n, col, s = SPACING) {
  const k = `${Math.round(x / SPACING)},${Math.round(y / SPACING)},${Math.round(z / SPACING)}`;
  if (seen.has(k)) return;
  seen.add(k);
  pts.push([x, y, z, n[0], n[1], n[2], col[0], col[1], col[2], s]);
}
let rng = 2463534242;
const rand = () => { rng ^= rng << 13; rng >>>= 0; rng ^= rng >>> 17; rng ^= rng << 5; rng >>>= 0; return rng / 4294967296; };
const CAND = 7_000_000;
for (let i = 0; i < CAND; i++) {
  let x = mix(-0.04, 1.04, rand()), y = mix(-0.01, 0.6, rand()), z = mix(-0.21, 0.21, rand());
  let d = sdf(x, y, z);
  if (Math.abs(d) > 0.05) continue;
  for (let it = 0; it < 7 && Math.abs(d) > 1.5e-4; it++) {
    const g = grad(x, y, z, d);
    x -= g[0] * d; y -= g[1] * d; z -= g[2] * d;
    d = sdf(x, y, z);
  }
  if (Math.abs(d) > 5e-4) continue;
  const n = grad(x, y, z, d);
  push(x, y, z, n, shade(x, y, z, n));
}
console.log('body splats', pts.length);

/* ================================================================ tubes: laces, hooks, pull loop */
function tube(path, r, colorAt) {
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
        // the braid: a faint twist pattern along the lace
        pts.push([...p, ...n, ...colorAt(p, n, f + i, th), Math.min(SPACING, r * 0.9)]);
      }
    }
  }
}
const laceCol = (p, n, s, th) => mul(C.lace, (0.8 + 0.2 * Math.max(0, n[1])) * (0.97 + 0.03 * Math.sin(th * 2 + s * 40)));
const copperCol = (p, n) => { const h = Math.max(0, n[1] * 0.6 + n[2] * 0.5 + 0.2); return mixc(C.copper, C.copperHi, Math.min(1, h * h)); };
const lift = 0.0075;
const onTop = (x, z) => [x, topAt(x, z) + lift, z];
function sideZ(x, y, sign) {
  let z = 0;
  for (let i = 0; i < 500; i++) { z += 0.0006 * sign; if (parts(x, y, z).outer > 0) return z; }
  return z;
}

// criss-cross lacing over the throat (bottom eyelet to top), with a straight bar at the toe end
for (let i = 0; i < EYE_N - 1; i++) {
  const e0 = eyelets[i], e1 = eyelets[i + 1];
  for (const sgn of [1, -1]) {
    const path = [];
    for (let s = 0; s <= 14; s++) {
      const f = s / 14;
      const x = mix(e0.x, e1.x, f), z = mix(sgn * e0.z, -sgn * e1.z, f);
      const p = onTop(x, z); p[1] += 0.004 * Math.sin(Math.PI * f) * (sgn > 0 ? 1 : 0.4);
      path.push(p);
    }
    tube(path, 0.0052, laceCol);
  }
}
{ const e = eyelets[EYE_N - 1]; const path = []; for (let s = 0; s <= 10; s++) { const z = mix(-e.z, e.z, s / 10); path.push(onTop(e.x, z)); } tube(path, 0.0052, laceCol); }

// copper speed hooks for the top two lace positions, on both sides; the lace runs out to them
for (const [j, e] of eyelets.slice(0, 2).entries()) for (const sgn of [1, -1]) {
  const hx = e.x - 0.012 - j * 0.008, hy = T(hx) - 0.035 - j * 0.01;
  const zz = sideZ(hx, hy, sgn);
  // hook: plate on the leather, then a curled claw
  tube([[hx + 0.013, hy - 0.016, zz], [hx + 0.010, hy, zz + sgn * 0.004], [hx, hy + 0.012, zz + sgn * 0.012], [hx - 0.012, hy + 0.009, zz + sgn * 0.014], [hx - 0.016, hy + 0.002, zz + sgn * 0.010]], 0.0056, copperCol);
  tube([onTop(e.x, sgn * e.z), [hx - 0.006, hy + 0.012, zz + sgn * 0.016]], 0.005, laceCol);
}
// knot at the top
{
  const e = eyelets[0], top = onTop(e.x - 0.006, 0);
  tube([[top[0] - 0.01, top[1] + 0.006, -0.02], [top[0] - 0.02, top[1] + 0.02, 0], [top[0] - 0.01, top[1] + 0.006, 0.02]], 0.006, laceCol);
}

// heel pull loop (flat strap, cream)
{
  const path = [];
  for (let s = 0; s <= 48; s++) {
    const th = s / 48 * Math.PI * 2;
    path.push([-0.006 - 0.016 * Math.max(0, Math.sin(th)), 0.43 + 0.05 * Math.cos(th), 0]);
  }
  tube(path, 0.0068, (p, n) => mul(C.leather, 0.86 + 0.12 * Math.max(0, n[1])));
}
console.log('total splats', pts.length);

/* ================================================================ write PLY
   viewer space: toe on the left, upright → (0.5 - x, y, -z) (a 180° turn about y, no mirroring)
   file space is y-down, because the viewer's default preset spins 180° about z:
   file = (x - 0.5, -y, -z) */
const props = ['x', 'y', 'z', 'nx', 'ny', 'nz', 'f_dc_0', 'f_dc_1', 'f_dc_2', 'opacity', 'scale_0', 'scale_1', 'scale_2', 'rot_0', 'rot_1', 'rot_2', 'rot_3'];
const header = `ply\nformat binary_little_endian 1.0\nelement vertex ${pts.length}\n${props.map((p) => `property float ${p}`).join('\n')}\nend_header\n`;
const hb = Buffer.from(header, 'ascii');
const body = new Float32Array(pts.length * props.length);
const SH0 = 0.28209479177387814;
pts.forEach((p, i) => {
  let [x, y, z, nx, ny, nz, r, g, b, s] = p;
  const fx = x - 0.5, fy = -y, fz = -z;
  const Nx = nx, Ny = -ny, Nz = -nz;
  // baked key + fill light, in model space
  const lit = 0.62 + 0.42 * Math.max(0, nx * 0.35 + ny * 0.84 + nz * 0.42) + 0.06 * Math.max(0, -nz) + 0.04 * Math.max(0, -nx);
  r *= lit; g *= lit; b *= lit;
  // disc splat: quaternion turning +Z onto the normal
  let qw = 1 + Nz, qx = -Ny, qy = Nx, qz = 0;
  if (qw < 1e-6) { qw = 0; qx = 1; qy = 0; qz = 0; }
  const ql = Math.hypot(qw, qx, qy, qz);
  body.set([fx, fy, fz, Nx, Ny, Nz,
    (clamp(r, 0, 1) - 0.5) / SH0, (clamp(g, 0, 1) - 0.5) / SH0, (clamp(b, 0, 1) - 0.5) / SH0,
    6, Math.log(s * 0.95), Math.log(s * 0.95), Math.log(s * 0.22),
    qw / ql, qx / ql, qy / ql, qz / ql], i * props.length);
});
writeFileSync(OUT, Buffer.concat([hb, Buffer.from(body.buffer)]));
console.log('wrote', OUT, ((hb.length + body.byteLength) / 1e6).toFixed(1) + ' MB');
