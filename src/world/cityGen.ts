import { HALF, RESERVE, SEED, reserved } from "../config";
import { clamp, fbm, pick, rng, vnoise } from "../util";
import { URBAN_R, coastZ, groundY, riverDist, riverHW, riverX, terrainHeight, urbanDist } from "./terrain";

export type Zone = "downtown" | "mid" | "low" | "industrial";
/** kind: 0 glass tower, 1 concrete block, 2 brick/plaster low-rise, 3 industrial, 4 rubble, 5 metal, 6 roof prop, 7 roof tile */
export interface Part { ox: number; oy: number; oz: number; sx: number; sy: number; sz: number; rot: number; shape: 0 | 1 | 2; kind: number }
export interface Building {
  id: number; x: number; z: number; w: number; d: number; h: number; y0: number; kind: number; zone: Zone; seed: number;
  parts: Part[]; floors: number; slender: number; capacity: number; pop: number; tint: [number, number, number];
}
export interface RoadLine { pos: number; hw: number; major: boolean }
export interface Block { x0: number; z0: number; x1: number; z1: number; type: "built" | "park" | "edge" | "hill"; zone: Zone }
export interface Bridge { axis: "x" | "z"; pos: number; a: number; b: number; hw: number; deck: number }
export interface CityData {
  buildings: Building[]; xs: RoadLine[]; zs: RoadLine[]; blocks: Block[];
  trees: { x: number; y: number; z: number; s: number }[];
  lamps: { x: number; y: number; z: number; rot: number }[];
  bridges: Bridge[]; downtown: { x: number; z: number }; population: number;
}

const DC = { x: 90, z: 300 };
const PAL_GLASS = ["#3f6f8f", "#4a7fa0", "#35608a", "#5b8fa6", "#2f5877", "#4c7d8c", "#6a8fb0", "#3a6a78"];
const PAL_CONC = ["#b9c4cc", "#c6cfd6", "#a9b6c0", "#d2d8dc", "#9fb0bc", "#bcc8c9", "#aab7c4", "#c3ccd3", "#b0bcc6"];
const PAL_BRICK = ["#8a98a6", "#9aa7b3", "#7d8c9a", "#a8b3bd", "#8696a0", "#93a1ad"];
const PAL_IND = ["#7f8d99", "#929fa8", "#6b7b88", "#a0aab0", "#74858a"];
const PAL_ROOF = ["#4d5a66", "#5b6670", "#46535f", "#58636d"];
const smoothstep01 = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };
function rgb(hex: string): [number, number, number] { const n = parseInt(hex.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; }

export function zoneAt(x: number, z: number): Zone {
  const d = Math.hypot(x - DC.x, z - DC.z) * (0.9 + 0.2 * vnoise(x * 0.004, z * 0.004));
  if (x < -470 && z > 120 && z < coastZ(x) - 40) return "industrial";
  if (d < 300) return "downtown";
  if (d < 640) return "mid";
  return "low";
}

export function generateCity(): CityData {
  const r = rng(SEED);
  const mk = (): RoadLine[] => {
    const out: RoadLine[] = []; let p = -HALF - 30, i = 0;
    while (p < HALF + 30) {
      const major = i % 4 === 2;
      out.push({ pos: p, hw: major ? 10 : 5.5, major });
      p += (major ? 90 : 75) + r() * 40; i++;
    }
    return out;
  };
  const xs = mk(), zs = mk();
  // ---- real-city street hierarchy, applied on top of the skeleton so civic sites, metro and airport stay on their blocks
  const keepX = (p: number) => RESERVE.some((q) => Math.abs(p - q.x) < q.hw + 34);
  const keepZ = (p: number) => RESERVE.some((q) => Math.abs(p - q.z) < q.hd + 34) || Math.abs(p - 262) < 6 || Math.abs(p - 59) < 6 || Math.abs(p - 58.8) < 6;
  const rework = (lines: RoadLine[], c: number, keep: (p: number) => boolean, siteHalf: (p: number) => boolean) => {
    // 1. outskirts: drop alternate minor streets -> large suburban superblocks (never next to a civic site, bridge approach or metro)
    let dropped = false; const out: RoadLine[] = [];
    for (const l of lines) {
      const far = Math.abs(l.pos - c) > 620;
      if (far && !l.major && !keep(l.pos) && !dropped && Math.abs(l.pos) < HALF + 10) { dropped = true; continue; }
      dropped = false; out.push(l);
    }
    // 2. dense core: split wide blocks into Manhattan-sized ones
    const core: RoadLine[] = [];
    for (let i = 0; i < out.length; i++) {
      core.push(out[i]);
      const nx = out[i + 1]; if (!nx) break;
      const mid = (out[i].pos + nx.pos) / 2;
      if (Math.abs(mid - c) < 300 && nx.pos - out[i].pos > 98 && !siteHalf(mid)) core.push({ pos: mid, hw: 4.5, major: false });
    }
    // 3. boulevards: the main avenues through the centre get a wide carriageway with a planted median
    for (const l of core) if (l.major && Math.abs(l.pos - c) < 560 && !(c === DC.z && (Math.abs(l.pos - 262) < 8 || Math.abs(l.pos - 59) < 8)) && !RESERVE.some((q) => Math.abs(l.pos - (c === DC.x ? q.x : q.z)) < (c === DC.x ? q.hw : q.hd) + 3)) l.hw = 14;
    return core;
  };
  const xsR = rework(xs, DC.x, keepX, (m) => RESERVE.some((q) => Math.abs(m - q.x) < q.hw + 6)), zsR = rework(zs, DC.z, keepZ, (m) => RESERVE.some((q) => Math.abs(m - q.z) < q.hd + 6));
  xs.length = 0; xs.push(...xsR); zs.length = 0; zs.push(...zsR);
  const blocks: Block[] = [], buildings: Building[] = [], trees: CityData["trees"] = [], lamps: CityData["lamps"] = [];
  const SW = 3;

  const addTree = (x: number, z: number) => { if (reserved(x, z)) return; const y = groundY(x, z); if (y > 1.1 && riverDist(x, z) > 8 && trees.length < 11000) trees.push({ x, y, z, s: 0.7 + r() * 0.9 }); };

  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < zs.length - 1; j++) {
    const x0 = xs[i].pos + xs[i].hw + SW, x1 = xs[i + 1].pos - xs[i + 1].hw - SW;
    const z0 = zs[j].pos + zs[j].hw + SW, z1 = zs[j + 1].pos - zs[j + 1].hw - SW;
    if (x1 - x0 < 20 || z1 - z0 < 20 || x1 < -HALF - 40 || x0 > HALF + 40 || z1 < -HALF - 40 || z0 > HALF + 40) continue;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    let minH = 1e9, maxH = -1e9, nearRiver = false;
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) {
      const px = x0 + ((x1 - x0) * a) / 4, pz = z0 + ((z1 - z0) * b) / 4, h = groundY(px, pz);
      minH = Math.min(minH, h); maxH = Math.max(maxH, h);
      if (riverDist(px, pz) < 24 && pz < coastZ(px) + 30) nearRiver = true;
    }
    const zone = zoneAt(cx, cz);
    const dPark = Math.hypot(cx + 120, cz - 120);
    let type: Block["type"] = "built";
    if (minH < 1.2 || nearRiver) type = "edge";
    else if (maxH - minH > 7) type = "hill";
    else if (dPark < 125 || (r() < 0.06 && zone !== "downtown")) type = "park";
    else if (urbanDist(cx, cz) > URBAN_R + 140) type = "edge"; // open meadow beyond the sprawl
    blocks.push({ x0, z0, x1, z1, type, zone });
    const area = (x1 - x0) * (z1 - z0);
    if (type === "hill") { for (let k = 0; k < area / 110; k++) addTree(x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)); continue; }
    if (type === "park") { for (let k = 0; k < area / 150; k++) addTree(x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)); continue; }
    if (type === "edge") { if (minH > 0.6) for (let k = 0; k < area / 700; k++) addTree(x0 + r() * (x1 - x0), z0 + r() * (z1 - z0)); continue; }

    const target = zone === "downtown" ? 62 + r() * 30 : zone === "mid" ? 30 + r() * 12 : zone === "low" ? 17 + r() * 8 : 70 + r() * 30;
    const lots: number[][] = [];
    const split = (a0: number, b0: number, a1: number, b1: number) => {
      const w = a1 - a0, d = b1 - b0;
      if (w <= target * 1.35 && d <= target * 1.35) { lots.push([a0, b0, a1, b1]); return; }
      if (w >= d) { const s = a0 + w * (0.4 + r() * 0.2); split(a0, b0, s, b1); split(s, b0, a1, b1); }
      else { const s = b0 + d * (0.4 + r() * 0.2); split(a0, b0, a1, s); split(a0, s, a1, b1); }
    };
    split(x0, z0, x1, z1);
    for (const [a0, b0, a1, b1] of lots) {
      const gap = zone === "downtown" ? 3 + r() * 4 : zone === "mid" ? 2 + r() * 1.5 : zone === "low" ? 1.5 + r() : 5;
      const w = a1 - a0 - 2 * gap, d = b1 - b0 - 2 * gap;
      if (w < 7 || d < 7) continue;
      if (r() < 0.05) { addTree((a0 + a1) / 2, (b0 + b1) / 2); continue; }
      { const ud = urbanDist((a0 + a1) / 2, (b0 + b1) / 2); if (ud > URBAN_R - 260 && r() < smoothstep01((ud - (URBAN_R - 260)) / 300)) { if (r() < 0.35) addTree((a0 + a1) / 2, (b0 + b1) / 2); continue; } }
      const bx = (a0 + a1) / 2, bz = (b0 + b1) / 2;
      if (reserved(bx, bz)) continue;
      if (bz < coastZ(bx) + 30 && riverDist(bx, bz) < 30 + Math.max(w, d) / 2) continue; // leave a riverside park strip
      const dd = Math.hypot(bx - DC.x, bz - DC.z);
      let h: number, kind: number;
      if (zone === "downtown") { const t = clamp(1 - dd / 330, 0, 1); h = 38 + (55 + 230 * t) * Math.pow(r(), 1.5); kind = r() < 0.68 ? 0 : 1; }
      else if (zone === "mid") { h = 15 + 44 * Math.pow(r(), 1.3); kind = r() < 0.22 ? 0 : 1; }
      else if (zone === "low") { h = 6 + 12 * r(); kind = r() < 0.55 ? 2 : 1; }
      else { h = 8 + 7 * r(); kind = 3; }
      const floorH = kind === 0 ? 3.9 : kind === 3 ? 8 : 3.2;
      const floors = Math.max(2, Math.round(h / floorH)); h = floors * floorH;
      let y0 = 1e9;
      for (const [px, pz] of [[bx - w / 2, bz - d / 2], [bx + w / 2, bz - d / 2], [bx - w / 2, bz + d / 2], [bx + w / 2, bz + d / 2], [bx, bz]]) y0 = Math.min(y0, groundY(px, pz));
      y0 -= 0.3;
      const pal = kind === 0 ? PAL_GLASS : kind === 1 ? PAL_CONC : kind === 2 ? PAL_BRICK : PAL_IND;
      const tint = rgb(pick(r, pal)).map((v) => v * (0.85 + r() * 0.3)) as [number, number, number];
      const parts: Part[] = [];
      const box = (ox: number, oy: number, oz: number, sx: number, sy: number, sz: number, k = kind): Part => { const p: Part = { ox, oy, oz, sx, sy, sz, rot: 0, shape: 0, kind: k }; parts.push(p); return p; };
      if (h > 70) {
        const ph = Math.min(14, h * 0.18);
        box(0, 0, 0, w * (0.9 + r() * 0.1), ph, d * (0.9 + r() * 0.1));
        const tw = w * (0.6 + r() * 0.2), td = d * (0.6 + r() * 0.2), ox = (r() - 0.5) * (w - tw) * 0.6, oz = (r() - 0.5) * (d - td) * 0.6;
        const mid = (h - ph) * (h > 140 ? 0.62 : 1);
        box(ox, ph, oz, tw, mid, td);
        if (h > 140) { const t2w = tw * 0.68, t2d = td * 0.68; box(ox, ph + mid, oz, t2w, h - ph - mid, t2d); if (h > 180) box(ox, h, oz, 1.6, h * 0.12, 1.6, 5); }
      } else box(0, 0, 0, w, h, d);
      if (kind === 0 && h > 40 && r() < 0.6) {
        // round stacked-ring tower with slightly offset floors
        parts.length = 0; const dia = Math.min(w, d) * (0.78 + r() * 0.16), n = 3 + Math.floor(r() * 3), seg = h / n; let rr = dia;
        for (let k = 0; k < n; k++) { rr = dia * (1 - 0.06 * k) * (0.94 + r() * 0.1); parts.push({ ox: (r() - 0.5) * dia * 0.07, oy: k * seg, oz: (r() - 0.5) * dia * 0.07, sx: rr, sy: seg, sz: rr, rot: 0, shape: 2, kind: 0 }); }
      }
      if (kind === 2 && h < 14 && r() < 0.8) { const along = w >= d ? 1 : 0; const p = box(0, h, 0, along ? w : d, 0.3 * Math.min(w, d), along ? d : w, 7); p.shape = 1; p.rot = along ? 0 : Math.PI / 2; }
      else if (h > 12) {
        const np = 1 + Math.floor(r() * 3);
        for (let k = 0; k < np; k++) { const sx = 2 + r() * 3, sz = 2 + r() * 3, top = h > 70 ? 0 : 0; void top; box((r() - 0.5) * (w - sx - 1), h, (r() - 0.5) * (d - sz - 1), sx, 1.2 + r() * 2.2, sz, 6); }
      }
      const cap = (kind === 0 ? 1.25 : kind === 1 ? 0.95 : kind === 2 ? 0.72 : 0.9) * (0.8 + r() * 0.45);
      buildings.push({ id: buildings.length, x: bx, z: bz, w, d, h, y0, kind, zone, seed: r(), parts, floors, slender: h / Math.min(w, d), capacity: cap, pop: Math.round((w * d * floors) / (kind === 3 ? 120 : kind === 0 ? 22 : 30)), tint });
    }
  }

  // riparian trees on both banks
  for (let z = -1400; z < 520; z += 9) for (const side of [-1, 1]) { const hw = riverHW(z); if (r() < 0.8) addTree(riverX(z) + side * (hw + 12 + r() * 20), z + (r() - 0.5) * 8); }
  // trees and street lamps along roads
  const lineItems = (lines: RoadLine[], axis: "x" | "z") => {
    for (const ln of lines) for (let t = -HALF - 20; t < HALF + 20; t += ln.major ? 36 : 14 + r() * 4) {
      for (const side of [-1, 1]) {
        const off = ln.hw + 1.6 * (side), px = axis === "x" ? ln.pos + side * (ln.hw + 1.6) : t, pz = axis === "x" ? t : ln.pos + side * (ln.hw + 1.6);
        void off;
        if (ln.hw > 12 && side === 1 && r() < 0.8) addTree(ln.hw > 12 ? (axis === "x" ? ln.pos : t) : px, axis === "x" ? t : ln.pos);
        if (ln.major) { if (side === 1 || r() < 0.5) { const y = groundY(px, pz); if (y > 1.1 && riverDist(px, pz) > 6) lamps.push({ x: px, y, z: pz, rot: axis === "x" ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2) }); } }
        else if (r() < 0.25 && urbanDist(px, pz) < URBAN_R + 20) { const y = groundY(px, pz); if (y > 1.1 && riverDist(px, pz) > 6 && lamps.length < 3000) lamps.push({ x: px, y, z: pz, rot: 0 }); }
        if (r() < (ln.major ? 0.0 : 0.5) && zoneAt(px, pz) !== "downtown") addTree(px + (r() - 0.5) * 2, pz + (r() - 0.5) * 2);
      }
    }
  };
  lineItems(xs, "x"); lineItems(zs, "z");

  // bridges where road lines cross the river
  const bridges: Bridge[] = [];
  const scan = (lines: RoadLine[], axis: "x" | "z") => {
    for (const ln of lines) {
      let a: number | null = null;
      for (let t = -HALF - 40; t <= HALF + 40; t += 3) {
        const px = axis === "x" ? ln.pos : t, pz = axis === "x" ? t : ln.pos;
        const inR = riverDist(px, pz) < 3 && pz < coastZ(px) - 8 && (terrainHeight(px, pz) < 0.6 || pz < -20);
        if (inR && a === null) a = t;
        if ((!inR || t > HALF + 38) && a !== null) {
          const b = t;
          if (b - a < 260) {
            const ea = axis === "x" ? groundY(ln.pos, a - 12) : groundY(a - 12, ln.pos), eb = axis === "x" ? groundY(ln.pos, b + 12) : groundY(b + 12, ln.pos);
            bridges.push({ axis, pos: ln.pos, a: a - 10, b: b + 10, hw: ln.hw + 1.5, deck: Math.max(ea, eb) + 0.7 });
          }
          a = null;
        }
      }
    }
  };
  scan(xs, "x"); scan(zs, "z");
  // every street that meets the river inside the built-up area gets a small bridge; crossings out in the countryside are dropped
  { const st = (b: Bridge) => (b.axis === "z" ? b.pos : (b.a + b.b) / 2), keep = bridges.filter((b) => { const z = st(b), x = riverX(z); return urbanDist(x, z) < URBAN_R + 20 && z < 520; }).sort((p, q) => (q.hw - p.hw) || (st(p) - st(q))), fixed = [-520, -330, -70, 330, 430, 505], out: Bridge[] = [];
    for (const b of keep) if (fixed.every((f) => Math.abs(f - st(b)) > 110) && out.every((o) => Math.abs(st(o) - st(b)) > 170)) out.push(b);
    bridges.length = 0; bridges.push(...out); }
  void riverX; void riverHW; void fbm;
  return { buildings, xs, zs, blocks, trees, lamps, bridges, downtown: DC, population: buildings.reduce((s, b) => s + b.pop, 0) };
}
