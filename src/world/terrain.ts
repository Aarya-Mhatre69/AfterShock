import * as THREE from "three";
import { HALF, NEAR_MIN, NEAR_SPAN } from "../config";
import { clamp, fbm, lerp, smoothstep } from "../util";

/** Shoreline z (sea lies at larger z). Includes a harbour bay in the west and a headland in the east. */
export const coastZ = (x: number) =>
  560 + 120 * Math.sin(x * 0.0042 + 0.8) + 60 * Math.sin(x * 0.011 + 2.1) + 35 * Math.sin(x * 0.027)
  - 170 * Math.exp(-(((x + 560) / 120) ** 2)) + 110 * Math.exp(-(((x - 820) / 190) ** 2));
/** Organic urban footprint: a distance from the city centre, stretched toward the airport and wobbled so the fringe is ragged. Same formula lives in the ground shader. */
export const URBAN_R = 1000;
export function urbanDist(x: number, z: number) {
  const dx = (x - 90) * (x > 90 ? 0.72 : 0.94), dz = (z - 300) * 0.9, n = Math.sin(x * 0.0036 + 1.1) * 0.5 + Math.sin(z * 0.0047 + 0.3) * 0.35 + Math.sin((x + z) * 0.0029) * 0.25;
  return Math.hypot(dx, dz) * (1 + 0.12 * n);
}
export const riverX = (z: number) => 260 + 170 * Math.sin(z * 0.0032 + 0.4) + 34 * Math.sin(z * 0.009) + 26 * Math.sin(z * 0.019 + 1.3) * (1 - smoothstep(-120, 200, z));
/** river bed level: falls steadily from the mountains to the sea, so the stream always flows downhill */
const oldBed = (z: number) => -2.0 + 0.012 * Math.max(0, 140 - z) - 1.2 * (1 - smoothstep(-100, 160, z));
let bedTab: Float32Array | null = null; const BZ0 = -2800, BDZ = 16, BN = 220;
function buildBed() {
  // follow the real ground along the river's course: smooth it, sink it a few metres, and never let it rise going downstream
  const g = new Float32Array(BN); for (let i = 0; i < BN; i++) { const z = BZ0 + i * BDZ; g[i] = terrainHeight(riverX(z), z, false); }
  const b = new Float32Array(BN); let run = 1e9;
  for (let i = 0; i < BN; i++) { let a = 0, n = 0; for (let k = -22; k <= 22; k++) { const j = i + k; if (j >= 0 && j < BN) { a += g[j]; n++; } } run = Math.min(run - 0.05, a / n - 3.4); b[i] = run; }
  return b;
}
export function riverBed(z: number) {
  if (!bedTab) bedTab = buildBed();
  const f = clamp((z - BZ0) / BDZ, 0, BN - 1.001), i = Math.floor(f), tab = lerp(bedTab[i], bedTab[i + 1], f - i);
  return lerp(tab, oldBed(z), smoothstep(-220, -40, z));
}
export const riverHW = (z: number) => 15 + 18 * smoothstep(-1100, 250, z) + 14 * smoothstep(-300, 450, z) + 26 * smoothstep(150, 650, z);
/** < 0 inside the river channel (landward of the coast), > 0 outside. */
export const riverDist = (x: number, z: number) => Math.abs(x - riverX(z)) - riverHW(z);

export function terrainHeight(x: number, z: number, carve = true): number {
  const inland = coastZ(x) - z;
  const nz = fbm(x * 0.004 + 11, z * 0.004 + 7, 4) - 0.5;
  let h: number;
  if (inland < 0) {
    const o = -inland;
    h = -14 * smoothstep(0, 420, o) - 0.8 * smoothstep(0, 40, o) - 12 * smoothstep(500, 1800, o) + nz * 1.2 * smoothstep(0, 200, o);
  } else {
    const beach = smoothstep(0, 110, inland);
    h = beach * 2.6 + smoothstep(110, 650, inland) * 3.4 + nz * 1.6 * beach;
    const hf = Math.pow(smoothstep(-380, -1250, z), 1.25);
    const ridge = 1 - Math.abs(fbm(x * 0.0022 + 3, z * 0.0022 + 9, 4) * 2 - 1);
    h += hf * (26 + 95 * ridge * ridge) * (0.55 + 0.45 * fbm(x * 0.0015, z * 0.0015 + 30, 3));
    h += 24 * Math.exp(-(((x + 640) ** 2 + (z + 40) ** 2) / (150 * 150)));
    h += 14 * Math.exp(-(((x - 720) ** 2 + (z + 300) ** 2) / (140 * 140)));
    const edge = Math.max(-z, Math.abs(x) - 300);
    const mr = 1 - Math.abs(fbm(x * 0.0006 + 40, z * 0.0006 + 5, 4) * 2 - 1);
    h += smoothstep(1400, 4500, edge) * (180 + 700 * mr * mr) * smoothstep(-100, 500, inland);
    // river channel (bed rises upstream so the northern creek is dry)
    if (carve && z < coastZ(x) + 20) {
      const d = Math.abs(x - riverX(z)), hw = riverHW(z);
      const up = 1 - smoothstep(-100, 160, z), wide = 26 + 70 * up + 90 * (1 - smoothstep(-900, -250, z));
      if (d < hw + wide + 4) {
        // downstream: a real channel; upstream: only a shallow, wide swale so roads cross it at grade instead of hitting a gorge wall
        const bed = riverBed(z), cap = lerp(99, 9, up), tg = z < -150 ? bed : Math.max(bed, h - cap);
        const t = smoothstep(hw * 0.9, hw + wide, d);
        h = lerp(z < -150 || up > 0.15 ? tg : Math.min(tg, h), h, t);
      }
    }
  }
  return h;
}

/** Regular grid of terrain heights for fast sampling and for the near mesh. */
export class HeightGrid {
  readonly n: number; readonly step: number; readonly data: Float32Array;
  constructor(n = 440) {
    this.n = n; this.step = NEAR_SPAN / n;
    const m = n + 1; this.data = new Float32Array(m * m);
    for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) this.data[j * m + i] = terrainHeight(NEAR_MIN + i * this.step, NEAR_MIN + j * this.step);
  }
  sample(x: number, z: number) {
    const m = this.n + 1;
    const fx = clamp((x - NEAR_MIN) / this.step, 0, this.n - 1e-4), fz = clamp((z - NEAR_MIN) / this.step, 0, this.n - 1e-4);
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, d = this.data;
    return lerp(lerp(d[j * m + i], d[j * m + i + 1], u), lerp(d[(j + 1) * m + i], d[(j + 1) * m + i + 1], u), v);
  }
}

export let HG: HeightGrid;
export function initTerrain() { HG = new HeightGrid(440); return HG; }
export const groundY = (x: number, z: number) => HG.sample(x, z);
export function slopeAt(x: number, z: number) {
  const e = 3; return Math.hypot(groundY(x + e, z) - groundY(x - e, z), groundY(x, z + e) - groundY(x, z - e)) / (2 * e);
}
export const isLand = (x: number, z: number) => groundY(x, z) > 0.9;

export function buildNearGeometry(hg: HeightGrid) {
  const n = hg.n, m = n + 1, s = hg.step;
  const pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const k = (j * m + i) * 3, h = hg.data[j * m + i];
    pos[k] = NEAR_MIN + i * s; pos[k + 1] = h; pos[k + 2] = NEAR_MIN + j * s;
    const hl = hg.data[j * m + Math.max(i - 1, 0)], hr = hg.data[j * m + Math.min(i + 1, n)];
    const hu = hg.data[Math.max(j - 1, 0) * m + i], hd = hg.data[Math.min(j + 1, n) * m + i];
    const dx = (hr - hl) / (2 * s), dz = (hd - hu) / (2 * s), l = Math.hypot(dx, dz, 1);
    nor[k] = -dx / l; nor[k + 1] = 1 / l; nor[k + 2] = -dz / l;
  }
  const idx = new Uint32Array(n * n * 6); let q = 0;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
    idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = d;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), NEAR_SPAN);
  return g;
}

/** Coarse far-field ring (mountains, open sea floor) that surrounds the detailed mesh. */
export function buildFarGeometry() {
  const span = 30000, n = 150, s = span / n, m = n + 1, min = -span / 2, hole = HALF + 20 - 100;
  const pos = new Float32Array(m * m * 3), nor = new Float32Array(m * m * 3), hs = new Float32Array(m * m);
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) hs[j * m + i] = terrainHeight(min + i * s, min + j * s) - 2.5;
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const k = (j * m + i) * 3;
    pos[k] = min + i * s; pos[k + 1] = hs[j * m + i]; pos[k + 2] = min + j * s;
    const dx = (hs[j * m + Math.min(i + 1, n)] - hs[j * m + Math.max(i - 1, 0)]) / (2 * s), dz = (hs[Math.min(j + 1, n) * m + i] - hs[Math.max(j - 1, 0) * m + i]) / (2 * s);
    const l = Math.hypot(dx, dz, 1); nor[k] = -dx / l; nor[k + 1] = 1 / l; nor[k + 2] = -dz / l;
  }
  const idx: number[] = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const cx = min + (i + 0.5) * s, cz = min + (j + 0.5) * s;
    if (Math.abs(cx) < hole + s * 0.5 && Math.abs(cz) < hole + s * 0.5) continue;
    const a = j * m + i, b = a + 1, c = a + m, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), span);
  return g;
}
