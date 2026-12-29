// Generates the muscle-map figure from scratch: a neutral mannequin described as a signed
// distance field, with every muscle region raised as smooth panels. Run by hand after
// changing the shape:  node scripts/build-body.mjs
// Writes the 3D mesh (body-mesh.ts) and matching front/back outlines for the 2D map
// (body-paths.ts) to src/components/three. Units are metres: y up, z forward, figure's left +x.
import { Buffer } from 'node:buffer';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const out = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '../src/components/three');
const CELL = 0.0088;
/** Order is shared with REGIONS in body-regions.ts; 0 means no region. */
const REGIONS = ['chest', 'back', 'shoulders', 'quads', 'hamstrings', 'glutes', 'biceps', 'triceps', 'core', 'calves'];

// ---- Small maths ---------------------------------------------------------------------

const { min, max, abs, hypot, sin, cos, atan2, PI } = Math;
const clamp = (x, a, b) => min(b, max(a, x));
const smin = (a, b, k) => { const h = max(k - abs(a - b), 0) / k; return min(a, b) - (h * h * k) / 4; };

/** Cubic through rows of [t, ...values]; flat beyond the ends. */
function curve(rows) {
  return (t) => {
    const n = rows.length;
    if (t <= rows[0][0]) return rows[0].slice(1);
    if (t >= rows[n - 1][0]) return rows[n - 1].slice(1);
    let i = 0;
    while (t > rows[i + 1][0]) i++;
    const [p0, p1, p2, p3] = [rows[max(0, i - 1)], rows[i], rows[i + 1], rows[min(n - 1, i + 2)]];
    const h = p2[0] - p1[0], u = (t - p1[0]) / h, u2 = u * u, u3 = u2 * u;
    return p1.slice(1).map((_, k) => {
      const j = k + 1;
      const m1 = ((p2[j] - p0[j]) / (p2[0] - p0[0] || 1)) * h, m2 = ((p3[j] - p1[j]) / (p3[0] - p1[0] || 1)) * h;
      return (2 * u3 - 3 * u2 + 1) * p1[j] + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * p2[j] + (u3 - u2) * m2;
    });
  };
}

/** Distance to a superellipse with radii a, b (first-order, exact on the surface). */
function oval(x, y, a, b, n = 2) {
  const k = (abs(x / a) ** n + abs(y / b) ** n) ** (1 / n);
  if (k < 1e-4) return -min(a, b);
  const gx = (abs(x / a) ** (n - 1) / a), gy = (abs(y / b) ** (n - 1) / b);
  return (k ** (n - 1) * (k - 1)) / hypot(gx, gy);
}
const ellipsoid = (x, y, z, c, r) => {
  const px = x - c[0], py = y - c[1], pz = z - c[2];
  const k = hypot(px / r[0], py / r[1], pz / r[2]);
  const g = hypot(px / r[0] ** 2, py / r[1] ** 2, pz / r[2] ** 2);
  return g < 1e-6 ? -min(...r) : (k * (k - 1)) / g;
};
function capsule(x, y, z, a, b, ra, rb) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], p = [x - a[0], y - a[1], z - a[2]];
  const t = clamp((p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), 0, 1);
  return hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - (ra + (rb - ra) * t);
}

/** Smooth closed outline through the given points, as a signed distance in 2D. */
function shape(points, sx = 1) {
  const n = points.length, v = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [points[(i + n - 1) % n], points[i], points[(i + 1) % n], points[(i + 2) % n]];
    for (let s = 0; s < 7; s++) {
      const t = s / 7;
      const f = (k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3);
      v.push([f(0) * sx, f(1)]);
    }
  }
  return (x, y) => {
    x *= sx;
    let best = 1e9, inside = false;
    for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
      const ex = v[j][0] - v[i][0], ey = v[j][1] - v[i][1], wx = x - v[i][0], wy = y - v[i][1];
      const t = clamp((wx * ex + wy * ey) / (ex * ex + ey * ey), 0, 1);
      best = min(best, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
      if (v[i][1] > y !== v[j][1] > y && x < (ex * wy) / ey + v[i][0]) inside = !inside;
    }
    return Math.sqrt(best) * (inside ? -1 : 1);
  };
}

/**
 * A limb segment: oval cross-sections swept along a bone, with separate front, back, outer
 * and inner radii. Rows are [t, front, back, outer, inner]. Also returns limb coordinates:
 * the angle around it (0 front, +90° outward, 180° back) and the distance along it.
 */
function limb(a, b, rows) {
  const len = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const w = [(b[0] - a[0]) / len, (b[1] - a[1]) / len, (b[2] - a[2]) / len];
  const k = w[2], fl = hypot(-w[0] * k, -w[1] * k, 1 - w[2] * k);
  const f = [(-w[0] * k) / fl, (-w[1] * k) / fl, (1 - w[2] * k) / fl];
  const o = [-(w[1] * f[2] - w[2] * f[1]), -(w[2] * f[0] - w[0] * f[2]), -(w[0] * f[1] - w[1] * f[0])];
  const radii = curve(rows);
  return (x, y, z) => {
    const p = [x - a[0], y - a[1], z - a[2]];
    const l = p[0] * w[0] + p[1] * w[1] + p[2] * w[2];
    const u = p[0] * o[0] + p[1] * o[1] + p[2] * o[2], v = p[0] * f[0] + p[1] * f[1] + p[2] * f[2];
    const [rf, rb, ro, ri] = radii(l / len);
    const d = oval(u, v, u > 0 ? ro : ri, v > 0 ? rf : rb, 2.1);
    const past = max(-l, l - len, 0);
    return { d: past > 0 ? hypot(max(d, 0), past) : d, u, v, l, a: atan2(u, v) };
  };
}

// ---- The figure (left half; the right is its mirror) -------------------------------------

const SHOULDER = [0.2, 1.445, -0.014], ELBOW = [0.291, 1.158, -0.024], WRIST = [0.343, 0.912, 0.024];
const HIP = [0.088, 0.93, 0.0], KNEE = [0.104, 0.49, 0.006], ANKLE = [0.112, 0.085, -0.028];

// [height, half width, front depth, back depth]
const torsoRows = curve([
  [0.82, 0.08, 0.066, 0.075], [0.87, 0.118, 0.084, 0.09], [0.93, 0.148, 0.094, 0.1], [1.0, 0.145, 0.097, 0.09],
  [1.09, 0.135, 0.095, 0.08], [1.18, 0.144, 0.102, 0.087], [1.28, 0.167, 0.112, 0.105], [1.36, 0.177, 0.108, 0.115],
  [1.43, 0.166, 0.086, 0.106], [1.48, 0.115, 0.058, 0.086], [1.52, 0.06, 0.045, 0.07],
]);
const upperArm = limb(SHOULDER, ELBOW, [
  [0, 0.052, 0.052, 0.048, 0.048], [0.3, 0.05, 0.053, 0.045, 0.045], [0.6, 0.051, 0.049, 0.043, 0.044], [0.85, 0.041, 0.041, 0.041, 0.04], [1, 0.038, 0.038, 0.042, 0.039],
]);
const forearm = limb(ELBOW, WRIST, [
  [0, 0.038, 0.038, 0.042, 0.039], [0.25, 0.043, 0.039, 0.047, 0.04], [0.5, 0.039, 0.035, 0.041, 0.035], [0.8, 0.031, 0.028, 0.028, 0.025], [1, 0.029, 0.026, 0.022, 0.021],
]);
const hand = limb(WRIST, [0.357, 0.735, 0.06], [
  [0, 0.029, 0.026, 0.022, 0.021], [0.2, 0.038, 0.034, 0.021, 0.02], [0.42, 0.043, 0.041, 0.019, 0.018], [0.68, 0.037, 0.039, 0.016, 0.015], [0.9, 0.028, 0.03, 0.013, 0.012], [1, 0.016, 0.018, 0.008, 0.008],
]);
const thigh = limb(HIP, KNEE, [
  [0, 0.05, 0.05, 0.045, 0.05], [0.1, 0.078, 0.075, 0.068, 0.07], [0.22, 0.091, 0.084, 0.08, 0.079], [0.45, 0.087, 0.078, 0.077, 0.07], [0.7, 0.07, 0.064, 0.062, 0.058], [0.88, 0.057, 0.051, 0.052, 0.053], [1, 0.054, 0.049, 0.05, 0.051],
]);
const shin = limb(KNEE, ANKLE, [
  [0, 0.054, 0.049, 0.05, 0.051], [0.12, 0.046, 0.056, 0.05, 0.05], [0.3, 0.044, 0.073, 0.056, 0.055], [0.48, 0.041, 0.063, 0.048, 0.046], [0.72, 0.035, 0.04, 0.035, 0.034], [0.9, 0.032, 0.033, 0.03, 0.03], [1, 0.034, 0.035, 0.031, 0.031],
]);
// [z, half width, height]
const footRows = curve([[-0.082, 0.014, 0.034], [-0.066, 0.028, 0.062], [-0.03, 0.034, 0.088], [0.02, 0.037, 0.082], [0.07, 0.043, 0.056], [0.12, 0.046, 0.038], [0.155, 0.04, 0.03], [0.182, 0.018, 0.018]]);

function foot(x, y, z) {
  const t = 0.12, px = (x - ANKLE[0]) * cos(t) - (z + 0.02) * sin(t), pz = (x - ANKLE[0]) * sin(t) + (z + 0.02) * cos(t) - 0.0;
  const [w, h] = footRows(pz);
  const d = oval(px, y - h * 0.42, w, h * 0.58, 2.4);
  const past = max(-0.082 - pz, pz - 0.182, 0);
  return max(past > 0 ? hypot(max(d, 0), past) : d, 0.003 - y);
}

function parts(x, y, z) {
  const [w, f, b] = torsoRows(y);
  const trunkEnd = max(0.82 - y, y - 1.52, 0);
  let torso = oval(x, z, w, z > 0 ? f : b, 2.25);
  if (trunkEnd > 0) torso = hypot(max(torso, 0), trunkEnd);
  torso = smin(torso, ellipsoid(x, y, z, [0.07, 1.35, 0.066], [0.082, 0.066, 0.048]), 0.05);
  torso = smin(torso, ellipsoid(x, y, z, [0.118, 1.285, -0.045], [0.062, 0.13, 0.058]), 0.05);
  torso = smin(torso, capsule(x, y, z, [0.02, 1.575, -0.03], [0.178, 1.468, -0.024], 0.036, 0.034), 0.06);
  const neck = capsule(x, y, z, [0, 1.47, -0.024], [0, 1.625, -0.012], 0.06, 0.054);
  const head = smin(ellipsoid(x, y, z, [0, 1.706, -0.008], [0.073, 0.088, 0.09]), ellipsoid(x, y, z, [0, 1.648, 0.026], [0.05, 0.062, 0.06]), 0.045);
  const glute = ellipsoid(x, y, z, [0.077, 0.922, -0.056], [0.086, 0.088, 0.07]);

  const ua = upperArm(x, y, z), fa = forearm(x, y, z), th = thigh(x, y, z), sh = shin(x, y, z);
  // Shoulder cap, stretched along the upper arm.
  const s = [x - 0.211, y - 1.424, z + 0.014], c = cos(0.33), n = sin(0.33);
  const delt = ellipsoid(s[0] * c + s[1] * n, -s[0] * n + s[1] * c, s[2], [0, 0, 0], [0.057, 0.092, 0.066]);
  const thumb = capsule(x, y, z, [0.345, 0.885, 0.04], [0.341, 0.812, 0.093], 0.0145, 0.011);
  const elbow = ellipsoid(x, y, z, ELBOW, [0.04, 0.042, 0.038]), knee = ellipsoid(x, y, z, [KNEE[0], KNEE[1], KNEE[2] + 0.003], [0.05, 0.062, 0.053]);
  const lower = smin(fa.d, smin(hand(x, y, z).d, thumb, 0.022), 0.006);
  const arm = smin(smin(smin(ua.d, elbow, 0.012), lower, 0.01), delt, 0.035);
  const leg = smin(smin(smin(th.d, knee, 0.012), sh.d, 0.01), foot(x, y, z), 0.035);
  const top = smin(smin(torso, neck, 0.05), head, 0.018);
  const hip = smin(torso, glute, 0.035);
  const all = smin(smin(smin(top, glute, 0.035), leg, 0.06), arm, 0.028);
  return { all, torso, hip, arm, leg, delt, glute, neck, head, ua, fa, th, sh, w, f, b };
}

// ---- Muscle panels ----------------------------------------------------------------------

const GAP = 0.0045;
const box = (x0, y0, x1, y1) => { const r = 0.25; const w = x1 - x0, h = y1 - y0; return [[x0 + w * r * 0.5, y0], [x1 - w * r * 0.5, y0], [x1, y0 + h * r], [x1, y1 - h * r], [x1 - w * r * 0.5, y1], [x0 + w * r * 0.5, y1], [x0, y1 - h * r], [x0, y0 + h * r]]; };

// Front and back of the trunk, drawn flat as [x, y].
const pec = shape([[0.006, 1.42], [0.045, 1.436], [0.105, 1.436], [0.152, 1.415], [0.163, 1.375], [0.143, 1.322], [0.092, 1.29], [0.035, 1.286], [0.007, 1.306]]);
const abs4 = [[0.007, 1.232, 0.056, 1.278], [0.007, 1.178, 0.058, 1.224], [0.007, 1.122, 0.057, 1.17]].map((r) => shape(box(...r)));
const absLow = shape([[0.007, 1.112], [0.05, 1.114], [0.056, 1.07], [0.045, 1.0], [0.022, 0.945], [0.007, 0.935]]);
const oblique = shape([[0.52, 1.215], [0.85, 1.238], [1.3, 1.215], [1.55, 1.15], [1.6, 1.07], [1.3, 1.015], [0.85, 0.985], [0.56, 1.02], [0.5, 1.12]], 0.135);
const trap = shape([[-0.04, 1.59], [0.03, 1.588], [0.052, 1.55], [0.1, 1.518], [0.155, 1.495], [0.17, 1.468], [0.115, 1.432], [0.062, 1.36], [0.016, 1.245], [-0.016, 1.245], [-0.062, 1.36]]);
const infra = shape([[0.07, 1.362], [0.112, 1.42], [0.155, 1.43], [0.178, 1.39], [0.15, 1.348], [0.09, 1.336]]);
const lat = shape([[0.42, 1.318], [0.8, 1.33], [1.2, 1.345], [1.5, 1.31], [1.45, 1.22], [1.05, 1.13], [0.6, 1.07], [0.33, 1.05], [0.26, 1.13], [0.2, 1.21]], 0.155);
const erector = shape([[0.006, 1.215], [0.022, 1.165], [0.034, 1.08], [0.034, 1.035], [0.022, 1.005], [0.006, 1.0]]);
const gluteShape = shape([[0.009, 0.965], [0.05, 0.998], [0.105, 1.0], [0.15, 0.965], [0.162, 0.905], [0.13, 0.858], [0.07, 0.842], [0.022, 0.856], [0.009, 0.9]]);
// Limbs: [angle, distance along the bone].
const biceps = shape([[-0.1, 0.105], [0.55, 0.13], [0.95, 0.18], [0.75, 0.235], [0.1, 0.268], [-0.6, 0.245], [-0.95, 0.19], [-0.7, 0.125]], 0.046);
const triOuter = shape([[1.55, 0.15], [2.1, 0.105], [2.75, 0.085], [2.95, 0.12], [2.92, 0.2], [2.5, 0.25], [1.85, 0.235], [1.5, 0.2]], 0.046);
const triInner = shape([[3.25, 0.075], [3.8, 0.085], [4.5, 0.12], [4.75, 0.18], [4.4, 0.24], [3.75, 0.262], [3.2, 0.225], [3.15, 0.14]], 0.046);
const rectus = shape([[-0.05, 0.06], [0.35, 0.05], [0.52, 0.15], [0.5, 0.26], [0.28, 0.355], [-0.02, 0.365], [-0.32, 0.3], [-0.48, 0.19], [-0.35, 0.1]], 0.075);
const vastusOut = shape([[0.75, 0.08], [1.2, 0.07], [1.6, 0.13], [1.65, 0.25], [1.35, 0.35], [0.85, 0.395], [0.52, 0.375], [0.62, 0.29], [0.68, 0.18]], 0.075);
const vastusIn = shape([[-0.62, 0.23], [-0.48, 0.31], [-0.22, 0.375], [-0.4, 0.415], [-0.9, 0.405], [-1.25, 0.35], [-1.15, 0.27], [-0.85, 0.21]], 0.07);
const hamOut = shape([[1.95, 0.1], [2.5, 0.11], [3.02, 0.105], [3.04, 0.23], [2.85, 0.33], [2.45, 0.415], [2.1, 0.39], [1.88, 0.26]], 0.072);
const hamIn = shape([[3.24, 0.105], [3.8, 0.11], [4.3, 0.13], [4.4, 0.25], [4.2, 0.38], [3.85, 0.415], [3.45, 0.33], [3.24, 0.23]], 0.072);
const calfOut = shape([[1.9, 0.055], [2.5, 0.03], [3.0, 0.045], [3.04, 0.13], [2.9, 0.2], [2.4, 0.205], [1.85, 0.165], [1.65, 0.1]], 0.056);
const calfIn = shape([[3.28, 0.045], [3.8, 0.03], [4.4, 0.055], [4.72, 0.12], [4.5, 0.19], [3.95, 0.232], [3.4, 0.215], [3.24, 0.13]], 0.056);

const wrap = (a) => (a < -1.4 ? a + 2 * PI : a);

/** Nearest muscle region and signed distance to its edge (negative inside). */
function muscle(x, y, z, p) {
  const side = Math.atan2(x / p.w, z / (z > 0 ? p.f : p.b));
  const onTorso = (d, k = 0.7) => max(d, (p.torso - min(p.arm, p.leg + 0.02)) * k + GAP);
  const onArm = (d) => max(d, (p.ua.d - min(p.torso, p.delt)) * 0.8 + GAP);
  const front = (d) => max(d, -z + 0.01), back = (d) => max(d, z - 0.0);
  const found = [];
  const add = (r, d) => found.push([r, d]);

  // Shoulder: everything on the cap, split into front, side and rear heads.
  const split = (a) => { const s = p.ua.u * cos(a) - p.ua.v * sin(a), t = p.ua.u * sin(a) + p.ua.v * cos(a); return t > -0.004 ? abs(s) : hypot(s, t + 0.004); };
  let delt = max((p.delt - min(p.torso, p.ua.d + 0.001)) * 0.8 + GAP, p.delt - 0.02);
  delt = max(delt, GAP - min(split(0.95), split(2.25)));
  add('shoulders', delt);

  if (p.leg > -0.02 || y > 0.9) {
    add('chest', onTorso(front(pec(x, y))));
    for (const a of abs4) add('core', front(a(x, y)));
    add('core', front(absLow(x, y)));
    add('core', onTorso(oblique(side, y)));
    const tr = max(back(trap(x, y)), (min(p.torso, p.neck) - min(p.arm, p.head)) * 0.7 + GAP);
    add('back', tr);
    add('back', onTorso(back(max(infra(x, y), GAP * 2.3 - trap(x, y)))));
    add('back', onTorso(max(lat(PI - side, y), GAP * 2.3 - trap(x, y), GAP * 2.3 - infra(x, y))));
    add('back', back(max(erector(x, y), GAP * 2.3 - trap(x, y))));
  }
  const glute = back(gluteShape(x, y)) + 0;
  if (y > 0.8 && y < 1.03) add('glutes', max(glute, z + 0.02));

  if (y < 0.95 && x < 0.24) {
    const a = p.th.a, b = wrap(a), l = p.th.l;
    const clear = GAP * 2.3 - gluteShape(x, y);
    if (z > -0.09 && l < 0.47) {
      add('quads', rectus(a, l));
      add('quads', vastusOut(a, l));
      add('quads', vastusIn(a, l));
    }
    if (l < 0.47) {
      add('hamstrings', max(hamOut(b, l), clear, z - 0.01));
      add('hamstrings', max(hamIn(b, l), clear, z - 0.01));
    }
    const c = wrap(p.sh.a), m = p.sh.l;
    if (m > -0.02) {
      add('calves', calfOut(c, m));
      add('calves', calfIn(c, m));
    }
  }
  if (x > 0.15 && y > 1.1) {
    const a = p.ua.a, b = wrap(a), l = p.ua.l;
    add('biceps', onArm(biceps(a, l)));
    add('triceps', onArm(triOuter(b, l)));
    add('triceps', onArm(triInner(b, l)));
  }
  let best = ['', 1];
  for (const f of found) if (f[1] < best[1]) best = f;
  return best;
}

const RELIEF = { chest: 0.009, back: 0.0065, shoulders: 0.0055, quads: 0.0075, hamstrings: 0.0075, glutes: 0.007, biceps: 0.009, triceps: 0.0075, core: 0.005, calves: 0.006 };

function field(x, y, z) {
  x = abs(x);
  const p = parts(x, y, z);
  if (abs(p.all) > 0.03) return { d: p.all, region: '', edge: 1 };
  const [region, edge] = muscle(x, y, z, p);
  const h = region ? RELIEF[region] : 0;
  const t = clamp(-edge / 0.024, 0, 1);
  // Domed panel; the shader darkens the groove around it.
  const dome = (1 - (1 - t) ** 2) * h;
  return { d: p.all - dome, region, edge };
}

// ---- Mesh: surface nets on the half volume, snapped onto the field -------------------------

function buildMesh() {
  const h = CELL, NX = Math.ceil(0.43 / h) + 1, NY = Math.ceil(1.84 / h) + 1, NZ = Math.ceil(0.4 / h) + 1;
  const X = (i) => (i - 0.5) * h, Y = (j) => -0.012 + j * h, Z = (k) => -0.17 + k * h;
  const at = (i, j, k) => i + NX * (j + NY * k);
  const g = new Float32Array(NX * NY * NZ);
  for (let k = 0; k < NZ; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) g[at(i, j, k)] = field(X(i), Y(j), Z(k)).d;

  const id = new Map(), pos = [], normal = [], region = [], edge = [];
  // Slopes are taken over about a cell, so shading stays smooth across the grooves.
  const grad = (x, y, z, e = 0.0016) => {
    const v = [field(x + e, y, z).d - field(x - e, y, z).d, field(x, y + e, z).d - field(x, y - e, z).d, field(x, y, z + e).d - field(x, y, z - e).d];
    const l = hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l, l / (2 * e)];
  };
  for (let k = 0; k < NZ - 1; k++) for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    let n = 0, sx = 0, sy = 0, sz = 0;
    const c = [];
    for (let q = 0; q < 8; q++) c.push(g[at(i + (q & 1), j + ((q >> 1) & 1), k + (q >> 2))]);
    for (let a = 0; a < 8; a++) for (const bit of [1, 2, 4]) {
      if (a & bit) continue;
      const b = a | bit;
      if (c[a] < 0 === c[b] < 0) continue;
      const t = c[a] / (c[a] - c[b]);
      sx += (a & 1) + (bit === 1 ? t : 0); sy += ((a >> 1) & 1) + (bit === 2 ? t : 0); sz += (a >> 2) + (bit === 4 ? t : 0);
      n++;
    }
    if (!n) continue;
    let p = [X(i) + (sx / n) * h, Y(j) + (sy / n) * h, Z(k) + (sz / n) * h];
    if (i === 0) p[0] = 0;
    let gr;
    for (let s = 0; s < 3; s++) {
      gr = grad(...p);
      const step = clamp(field(...p).d / max(gr[3], 0.5), -h * 0.4, h * 0.4);
      p = [p[0] - gr[0] * step, p[1] - gr[1] * step, p[2] - gr[2] * step];
      if (i === 0) p[0] = 0;
    }
    gr = grad(...p, 0.0045);
    const f = field(...p);
    id.set(at(i, j, k), pos.length / 3);
    pos.push(...p); normal.push(gr[0], gr[1], gr[2]);
    region.push(f.region ? REGIONS.indexOf(f.region) + 1 : 0); edge.push(f.edge);
  }
  const quads = [];
  const quad = (a, b, c, d, flip) => {
    const v = [a, b, c, d].map((q) => id.get(q));
    if (v.some((q) => q === undefined)) return;
    quads.push(...(flip ? [v[0], v[3], v[2], v[1]] : v));
  };
  for (let k = 1; k < NZ - 1; k++) for (let j = 1; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
    const s = g[at(i, j, k)] < 0;
    if (i + 1 < NX && s !== g[at(i + 1, j, k)] < 0) quad(at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k), !s);
    if (i > 0 && s !== g[at(i, j + 1, k)] < 0) quad(at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1), !s);
    if (i > 0 && s !== g[at(i, j, k + 1)] < 0) quad(at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k), !s);
  }
  const tri = [];
  for (let i = 0; i < quads.length; i += 4) tri.push(quads[i], quads[i + 1], quads[i + 2], quads[i], quads[i + 2], quads[i + 3]);
  return { pos, normal, region, edge, tri, quads };
}

// ---- 2D outlines: project the same mesh to the front and back, then trace each region -------

function trace(mesh, dir) {
  const S = 0.0025, W = Math.round(0.84 / S), H = Math.round(1.84 / S);
  const depth = new Float32Array(W * H).fill(-1e9), reg = new Uint8Array(W * H), edge = new Float32Array(W * H).fill(0.01);
  const { pos, region, edge: ed, tri } = mesh;
  for (const m of [1, -1]) for (let t = 0; t < tri.length; t += 3) {
    const v = [tri[t], tri[t + 1], tri[t + 2]];
    const q = v.map((i) => [(m * pos[3 * i] * dir + 0.42) / S, (1.82 - pos[3 * i + 1]) / S, pos[3 * i + 2] * dir]);
    const area = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
    if (abs(area) < 1e-9) continue;
    const xs = q.map((r) => r[0]), ys = q.map((r) => r[1]);
    for (let y = max(0, Math.ceil(min(...ys))); y <= min(H - 1, max(...ys)); y++) for (let x = max(0, Math.ceil(min(...xs))); x <= min(W - 1, max(...xs)); x++) {
      const b = ((x - q[0][0]) * (q[2][1] - q[0][1]) - (y - q[0][1]) * (q[2][0] - q[0][0])) / area;
      const c = ((q[1][0] - q[0][0]) * (y - q[0][1]) - (q[1][1] - q[0][1]) * (x - q[0][0])) / area;
      const a = 1 - b - c;
      if (a < 0 || b < 0 || c < 0) continue;
      const z = a * q[0][2] + b * q[1][2] + c * q[2][2], i = x + W * y;
      if (z <= depth[i]) continue;
      depth[i] = z;
      edge[i] = a * ed[v[0]] + b * ed[v[1]] + c * ed[v[2]];
      reg[i] = region[v[a > b && a > c ? 0 : b > c ? 1 : 2]];
    }
  }
  const contour = (val) => {
    const segs = new Map();
    const lerp = (a, b) => a / (a - b);
    for (let y = 0; y < H - 1; y++) for (let x = 0; x < W - 1; x++) {
      const v = [val(x + W * y), val(x + 1 + W * y), val(x + 1 + W * (y + 1)), val(x + W * (y + 1))];
      const k = (v[0] < 0) | ((v[1] < 0) << 1) | ((v[2] < 0) << 2) | ((v[3] < 0) << 3);
      if (!k || k === 15) continue;
      const E = [[x + lerp(v[0], v[1]), y], [x + 1, y + lerp(v[1], v[2])], [x + lerp(v[3], v[2]), y + 1], [x, y + lerp(v[0], v[3])]];
      const key = [`h${x},${y}`, `v${x + 1},${y}`, `h${x},${y + 1}`, `v${x},${y}`];
      const T = { 1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]], 5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]], 9: [[2, 0]], 10: [[0, 1], [2, 3]], 11: [[2, 1]], 12: [[1, 3]], 13: [[1, 0]], 14: [[0, 3]] }[k];
      for (const [a, b] of T) segs.set(key[a], [key[b], E[a]]);
    }
    const loops = [];
    while (segs.size) {
      let [k] = segs.keys();
      const loop = [];
      while (segs.has(k)) { const [n, p] = segs.get(k); segs.delete(k); loop.push(p); k = n; }
      loops.push(loop);
    }
    return loops;
  };
  const rdp = (p, eps) => {
    if (p.length < 3) return p;
    const [a, b] = [p[0], p.at(-1)], l = hypot(b[0] - a[0], b[1] - a[1]);
    let far = 0, at = 0;
    for (let i = 1; i < p.length - 1; i++) {
      const d = l < 1e-6 ? hypot(p[i][0] - a[0], p[i][1] - a[1]) : abs((b[0] - a[0]) * (a[1] - p[i][1]) - (a[0] - p[i][0]) * (b[1] - a[1])) / l;
      if (d > far) [far, at] = [d, i];
    }
    return far > eps ? [...rdp(p.slice(0, at + 1), eps).slice(0, -1), ...rdp(p.slice(at), eps)] : [a, b];
  };
  // One unit is 5 mm. Closed quadratic curves through edge midpoints keep the outline soft.
  const path = (loops, least, eps) => loops.filter((l) => l.length > least).map((l) => {
    const p = rdp([...l, l[0]], eps).slice(0, -1).map((q) => q.map((c) => c * S * 200));
    const mid = (i) => { const a = p[i % p.length], b = p[(i + 1) % p.length]; return `${((a[0] + b[0]) / 2).toFixed(1)} ${((a[1] + b[1]) / 2).toFixed(1)}`; };
    return `M${mid(0)}${p.map((_, i) => { const c = p[(i + 1) % p.length]; return `Q${c[0].toFixed(1)} ${c[1].toFixed(1)} ${mid(i + 1)}`; }).join('')}Z`;
  }).join('');
  const body = path(contour((i) => (depth[i] > -1e8 ? -1 : 1)), 40, 0.7);
  const regions = {};
  REGIONS.forEach((r, n) => {
    const d = path(contour((i) => (depth[i] > -1e8 && reg[i] === n + 1 ? edge[i] || 1e-6 : 0.004)), 18, 0.45);
    if (d) regions[r] = d;
  });
  return { body, regions };
}

// ---- Write -------------------------------------------------------------------------------

const mesh = buildMesh();
const count = mesh.pos.length / 3;
const b64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
/** Neighbouring values are close, so differences, split into low then high bytes, compress far better. */
function deltas(values, stride) {
  const n = values.length, out = new Uint8Array(n * 2);
  for (let k = 0, at = 0; k < stride; k++) for (let i = k; i < n; i += stride, at++) {
    const d = (values[i] - (i >= stride ? values[i - stride] : 0)) & 0xffff;
    out[at] = d & 255;
    out[n + at] = d >> 8;
  }
  return out;
}
const pos = Int16Array.from(mesh.pos, (v) => Math.round(v * 8000));
const nor = Int8Array.from(mesh.normal, (v) => Math.round(v * 127));
const edge = Int8Array.from(mesh.edge, (v) => clamp(Math.round(v * 5000), -127, 127));
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'body-mesh.ts'), `// Generated by scripts/build-body.mjs. Do not edit.
// Left half of the figure; the scene mirrors it. Positions in 1/8000 m and quad
// indices are stored as differences; edge is the distance to the muscle's edge in 0.2 mm.
export const vertices = ${count};
export const position = '${b64(deltas(pos, 3))}';
export const normal = '${b64(nor)}';
export const region = '${b64(Uint8Array.from(mesh.region))}';
export const edge = '${b64(edge)}';
export const quads = '${b64(deltas(mesh.quads, 4))}';
`);
const views = { front: trace(mesh, 1), back: trace(mesh, -1) };
writeFileSync(join(out, 'body-paths.ts'), `// Generated by scripts/build-body.mjs. Do not edit.
// Front and back outlines of the muscle-map figure, in a 168 × 368 box.
import type { Muscle } from '@/lib/exercises';

type View = { body: string; regions: Partial<Record<Muscle, string>> };
export const BODY: { front: View; back: View } = ${JSON.stringify(views, null, 2)};
`);
console.log(`${count} vertices, ${mesh.quads.length / 4} quads (half)`);
