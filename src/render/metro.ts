import * as THREE from "three";
import type { Ctx } from "../core";
import { U } from "./shared";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

const gy = (x: number, z: number) => Math.max(0, groundY(Math.max(-1300, Math.min(1300, x)), Math.max(-1300, Math.min(1300, z))));
const label = (text: string, w: number, h: number, bg: string, fg = "#fff") => {
  const cv = document.createElement("canvas"); cv.width = 256; cv.height = Math.round((256 * h) / w); const c = cv.getContext("2d")!; c.fillStyle = bg; c.fillRect(0, 0, 256, cv.height); c.fillStyle = fg; c.font = `700 ${Math.round(cv.height * 0.6)}px sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 128, cv.height / 2 + 2);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
};

const STEP = 8;
/** The loop runs down real street lines (z=262, x=742, z=-341, x=-662) with rounded corners, so the viaduct never cuts through buildings. */
function loopPts(): [number, number][] {
  const C: [number, number][] = [[-662, 262], [742, 262], [742, -341], [-662, -341]], R = 34, out: [number, number][] = [];
  for (let i = 0; i < 4; i++) {
    const p = C[i], a = C[(i + 3) % 4], b = C[(i + 1) % 4], da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const s: [number, number] = [p[0] + ((a[0] - p[0]) / da) * R, p[1] + ((a[1] - p[1]) / da) * R], e: [number, number] = [p[0] + ((b[0] - p[0]) / db) * R, p[1] + ((b[1] - p[1]) / db) * R];
    for (let k = 0; k <= 8; k++) { const t = k / 8, u = 1 - t; out.push([u * u * s[0] + 2 * u * t * p[0] + t * t * e[0], u * u * s[1] + 2 * u * t * p[1] + t * t * e[1]]); }
    const n = C[(i + 1) % 4], dn = Math.hypot(n[0] - p[0], n[1] - p[1]); for (let d = R + 60; d < dn - R - 60; d += 60) out.push([p[0] + ((n[0] - p[0]) / dn) * d, p[1] + ((n[1] - p[1]) / dn) * d]);
  }
  return out;
}
interface Def { name: string; color: string; loop: boolean; pts: [number, number][]; stops: [string, number, number][]; trains: number }
/** Main east-west line along the z=262 avenue, and the Highland Loop that leaves it at Westgate and Eastbridge and circles the mountain-side suburbs and the airport. */
const LINES: Def[] = [
  { name: "Main Line", color: "#6c2bd1", loop: false, trains: 2,
    pts: [[-1160, 262], [-600, 262], [0, 262], [600, 262], [1140, 262]],
    stops: [["Outskirts West", -1160, 262], ["Quarry Hill", -900, 262], ["Westgate", -650, 262], ["Ironworks", -400, 262], ["Stadium", -140, 262], ["Downtown", 150, 262], ["Civic Centre", 348, 262], ["Eastbridge", 700, 262], ["Harbour East", 980, 262], ["East Point", 1140, 262]] },
  { name: "Highland Loop", color: "#139a78", loop: true, trains: 3,
    pts: loopPts(),
    stops: [["Eastbridge", 700, 262], ["Northridge", 742, -60], ["Highland Park", 742, -250], ["Summit View", 420, -341], ["Pine Heights", -300, -341], ["Airport", -560, -341], ["Old Quarter", -662, -40], ["Westgate", -650, 262]] },
];

interface Path { def: Def; P: THREE.Vector3[]; ys: number[]; cum: number[]; len: number; stopS: number[] }
interface Train { g: THREE.Group; line: number; s: number; v: number; dir: 1 | -1; next: number; dwell: number; x: number; z: number }

/** Elevated metro: a viaduct along each line, stations, and trains that halt in blackouts and quakes. */
export class Metro {
  readonly group = new THREE.Group(); halted = false; forceHalt = false;
  private paths: Path[] = []; private trains: Train[] = []; private t = 0;
  constructor(private ctx: Ctx) {
    const geos: THREE.BufferGeometry[] = [];
    LINES.forEach((def, li) => {
      const curve = new THREE.CatmullRomCurve3(def.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)), def.loop, "centripetal", 0.5), len = curve.getLength(), n = Math.max(8, Math.round(len / STEP));
      const P = curve.getSpacedPoints(n).slice(0, def.loop ? n : n + 1), cum: number[] = [0]; for (let i = 1; i < P.length; i++) cum.push(cum[i - 1] + P[i].distanceTo(P[i - 1]));
      const N = P.length, raw = P.map((p) => Math.max(gy(p.x, p.z), 5.2) + 10.5), at = (i: number) => (def.loop ? (i + N) % N : Math.max(0, Math.min(N - 1, i)));
      const ys = raw.map((_, i) => { let s = 0, c = 0; for (let k = -5; k <= 5; k++) { s += raw[at(i + k)]; c++; } return s / c; });
      const stopS = def.stops.map(([, sx, sz]) => { let b = 0, bd = 1e9; P.forEach((p, i) => { const d = Math.hypot(p.x - sx, p.z - sz); if (d < bd) { bd = d; b = i; } }); const lv = ys[b]; for (let k = -5; k <= 5; k++) ys[at(b + k)] = lv; return b; });
      this.paths.push({ def, P, ys, cum, len: def.loop ? cum[N - 1] + P[N - 1].distanceTo(P[0]) : cum[N - 1], stopS });
      const segN = def.loop ? N : N - 1;
      for (let i = 0; i < segN; i++) {
        const a = P[i], b = P[(i + 1) % N], ya = ys[i], yb = ys[(i + 1) % N], dx = b.x - a.x, dz = b.z - a.z, hl = Math.hypot(dx, dz), len2 = Math.hypot(hl, yb - ya) + 0.2, yaw = Math.atan2(-dz, dx), pitch = Math.atan2(yb - ya, hl), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (ya + yb) / 2;
        if (li === 1 && Math.abs(a.z - 262) < 3 && Math.abs(b.z - 262) < 3) continue; // the loop shares the main-line viaduct
        const seg = (w: number, h: number, lat: number, dy: number, col: string) => paint(new THREE.BoxGeometry(len2, h, w).translate(0, dy, lat).rotateZ(pitch).rotateY(yaw).translate(mx, my, mz).toNonIndexed(), col);
        geos.push(seg(9, 1.3, 0, -0.65, "#8c959d"), seg(0.5, 1.1, -4.4, 0.55, "#aab2b9"), seg(0.5, 1.1, 4.4, 0.55, "#aab2b9"), seg(0.25, 0.2, -1.2, 0.1, "#3a4048"), seg(0.25, 0.2, 1.2, 0.1, "#3a4048"));
        if (i % 3 === 0) { const gg = gy(a.x, a.z), bot = Math.min(gg, 0) - 1.5; if (gg > 0.8 || i % 6 === 0) geos.push(paint(new THREE.CylinderGeometry(1.15, 1.45, ya - bot - 1.3, 10).translate(a.x, bot + (ya - bot - 1.3) / 2, a.z).toNonIndexed(), "#a7b0b8"), paint(new THREE.BoxGeometry(2.6, 1.2, 8.6).rotateY(yaw + Math.PI / 2).translate(a.x, ya - 1.6, a.z).toNonIndexed(), "#a7b0b8")); }
      }
      def.stops.forEach(([name], k) => {
        if (li === 1 && (name === "Eastbridge" || name === "Westgate")) return;
        const i = stopS[k], p = P[i], q = P[at(i + 1)], yaw = Math.atan2(-(q.z - p.z), q.x - p.x), y = ys[i], gm = new THREE.Group(); gm.position.set(p.x, 0, p.z); gm.rotation.y = yaw;
        const L: THREE.BufferGeometry[] = [paint(box(64, 1, 14, -32, y - 0.2, -7), "#c3c9ce"), paint(box(66, 0.6, 15, -33, y + 5.6, -7.5), "#2e3943")];
        for (let kk = 0; kk < 6; kk++) for (const dz of [-6.6, 6.6]) L.push(paint(box(0.4, 5.4, 0.4, -28 + kk * 11, y + 0.8, dz), "#2e3943"));
        L.push(paint(box(64, 2.4, 0.3, -32, y + 1, 6.9), "#6fb0d6"), paint(box(64, 2.4, 0.3, -32, y + 1, -6.9), "#6fb0d6"));
        const wc = new THREE.Vector3(6, 0, 15).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw), gg = gy(p.x + wc.x, p.z + wc.z) - gy(p.x, p.z);
        L.push(paint(box(9, 4.2, 8, 6, gg, 15), "#cfd5da"), paint(box(10, 0.5, 9, 6, gg + 4.2, 15), "#2e3943"));
        L.push(paint(new THREE.BoxGeometry(3.2, 0.5, Math.hypot(y - gg - 4, 14)).rotateX(Math.atan2(-(y - gg - 4), 14)).translate(6, (y + gg + 4) / 2, 8).toNonIndexed(), "#9aa3ab"));
        gm.add(new THREE.Mesh(merge(L.map((g) => (g.index ? g.toNonIndexed() : g))), vcMat()));
        const s1 = label(name.toUpperCase(), 14, 2, "#0d2a52", "#ffd24a"); s1.position.set(0, y + 4.4, -14.9); s1.rotation.y = Math.PI; gm.add(s1);
        const s2 = label(name.toUpperCase(), 14, 2, "#0d2a52", "#ffd24a"); s2.position.set(0, y + 4.4, 7); gm.add(s2);
        const mk = label("M", 3.4, 3.4, def.color); mk.position.set(6, gg + 6.2, 19.1); gm.add(mk);
        gm.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.group.add(gm);
      });
      for (let k = 0; k < def.trains; k++) {
        const car = (c0: number) => merge([paint(box(17, 3.1, 2.8, c0, 0.2, 0), "#eef2f5"), paint(box(17.02, 0.9, 2.82, c0, 0.2, 0), def.color), paint(box(16.4, 1.1, 2.86, c0, 1.6, 0), "#1f2e3b"), paint(box(16, 0.3, 2.4, c0, 3.3, 0), "#9aa5ae"), paint(box(1.2, 2.4, 2.6, c0 + 8.2, 0.4, 0), "#c8d0d6")]);
        const tg = new THREE.Group(); for (let c = 0; c < 4; c++) { const cm = new THREE.Mesh(car((c - 1.5) * 17.8), vcMat()); cm.castShadow = true; tg.add(cm); } tg.rotation.order = "YZX"; this.group.add(tg);
        const pa = this.paths[li], ns = def.stops.length;
        let startStop: number, dir: 1 | -1, next: number;
        if (def.loop) { startStop = Math.floor((k / def.trains) * ns); dir = 1; next = (startStop + 1) % ns; } else if (k) { startStop = ns - 1; dir = -1; next = ns - 2; } else { startStop = 0; dir = 1; next = 1; }
        this.trains.push({ g: tg, line: li, s: pa.cum[pa.stopS[startStop]], v: 0, dir, next, dwell: k * 3, x: 0, z: 0 });
      }
    });
    const m = new THREE.Mesh(merge(geos), vcMat()); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    ctx.scene.add(this.group); this.place();
  }

  private sample(pa: Path, s: number) {
    const N = pa.P.length, L = pa.len; s = pa.def.loop ? ((s % L) + L) % L : Math.max(0, Math.min(L, s));
    let lo = 0, hi = N - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (pa.cum[mid] <= s) lo = mid; else hi = mid - 1; }
    const a = pa.P[lo], b = pa.P[Math.min(lo + 1, N - 1) === lo && pa.def.loop ? 0 : Math.min(lo + 1, N - 1)] ?? a, nxt = pa.def.loop ? (lo + 1) % N : Math.min(lo + 1, N - 1);
    const segL = (lo + 1 < N ? pa.cum[lo + 1] : L) - pa.cum[lo], u = segL > 0 ? Math.min(1, (s - pa.cum[lo]) / segL) : 0, ya = pa.ys[lo], yb = pa.ys[nxt], bb = pa.P[nxt] ?? b;
    return { x: a.x + (bb.x - a.x) * u, z: a.z + (bb.z - a.z) * u, y: ya + (yb - ya) * u, dx: bb.x - a.x, dz: bb.z - a.z, dy: yb - ya };
  }
  stops() { const seen = new Set<string>(), out: { name: string; x: number; z: number }[] = []; for (const d of LINES) for (const [name, x, z] of d.stops) if (!seen.has(name)) { seen.add(name); out.push({ name, x, z }); } return out; }
  markers() { return this.stops().map((s) => ({ x: s.x, z: s.z, c: "#a566ff", r: 2.8 })).concat(this.trains.map((t) => ({ x: t.x, z: t.z, c: "#ffffff", r: 2 }))); }

  private place() {
    for (const t of this.trains) {
      const pa = this.paths[t.line], p = this.sample(pa, t.s), hl = Math.hypot(p.dx, p.dz) || 1; t.x = p.x; t.z = p.z;
      t.g.position.set(p.x, p.y + 0.5, p.z); t.g.rotation.y = Math.atan2(-p.dz * t.dir, p.dx * t.dir); t.g.rotation.z = Math.atan2(p.dy * t.dir, hl);
    }
  }
  update(dt: number) {
    this.t += dt; const b = U.uBlackout.value, q = U.uQuake.value;
    this.halted = (b.w > 0.4 && b.z > 80 && this.trains.some((t) => Math.hypot(t.x - b.x, t.z - b.y) < b.z * b.w)) || (q.w > 0.08 && q.z > 0) || this.forceHalt;
    for (const t of this.trains) {
      const pa = this.paths[t.line], def = pa.def, target = pa.cum[pa.stopS[t.next]];
      let dist = (target - t.s) * t.dir; if (def.loop) dist = (((target - t.s) % pa.len) + pa.len) % pa.len;
      let vt = Math.min(17, Math.sqrt(Math.max(0, 2 * 2.2 * Math.max(0, dist - 0.5))) + 0.8);
      if (t.dwell > 0) { t.dwell -= dt; vt = 0; } if (this.halted) vt = 0;
      t.v += (vt - t.v) * Math.min(1, dt * 1.8); t.s += t.dir * t.v * dt; if (def.loop) t.s = ((t.s % pa.len) + pa.len) % pa.len;
      if (dist < 0.8 && t.dwell <= 0 && t.v < 0.8) {
        t.dwell = 7;
        if (def.loop) t.next = (t.next + 1) % def.stops.length;
        else { const n = t.next + t.dir; if (n < 0 || n >= def.stops.length) { t.dir = (t.dir * -1) as 1 | -1; t.next += t.dir; } else t.next = n; }
      }
    }
    this.place();
  }
  reset() { this.halted = false; this.forceHalt = false; }
}
