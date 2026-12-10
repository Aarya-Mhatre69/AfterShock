import * as THREE from "three";
import { U } from "./shared";
import type { Ctx } from "../core";
import { coastZ, groundY, riverHW, riverX } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

/** Landmark sites (also listed in config.RESERVE so the generator keeps them clear). */
export const EXTRA_SITES = { exchange: { x: -136, z: 315 }, cathedral: { x: -334, z: 315 }, campus: { x: -334, z: 116 } };
const cone = (r: number, h: number, x: number, y: number, z: number, c: string, seg = 4, rot = Math.PI / 4) => paint(new THREE.ConeGeometry(r, h, seg).rotateY(rot).translate(x, y + h / 2, z).toNonIndexed(), c);
const cyl = (r: number, h: number, x: number, y: number, z: number, c: string, seg = 12) => paint(new THREE.CylinderGeometry(r, r, h, seg).translate(x, y + h / 2, z).toNonIndexed(), c);

/** Cathedral, university campus, stock exchange, cargo port with ships and freight rail, river footbridges. */
export class Extras {
  readonly group = new THREE.Group(); private rects: { x: number; z: number; hw: number; hd: number; h: number }[] = [];
  private ships: { g: THREE.Group; y: number; ph: number }[] = []; private cranes: THREE.Group[] = []; private train = new THREE.Group(); private trainX = 0; private trainDir = 1; private px = -640; private tz = 0; private t = 0; private clock: THREE.Mesh | null = null;
  constructor(private ctx: Ctx) {
    this.exchange(); this.cathedral(); this.campus(); this.port(); this.footbridges(); this.redBridges(); ctx.scene.add(this.group);
  }
  private place(g: THREE.Group, x: number, z: number, hw: number, hd: number, h: number) {
    const y = Math.max(...[[-hw, -hd], [hw, -hd], [-hw, hd], [hw, hd], [0, 0]].map(([a, b]) => groundY(x + a, z + b))) + 0.25; g.position.set(x, y, z);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.group.add(g); this.rects.push({ x, z, hw, hd, h });
    // flat plinth so the building meets the street grid cleanly
    const pl = new THREE.Mesh(new THREE.BoxGeometry(hw * 2 + 6, 0.8, hd * 2 + 6).translate(0, -0.2, 0), new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.95 })); pl.receiveShadow = true; g.add(pl);
  }
  blocked(x: number, z: number) { return this.rects.some((r) => Math.abs(x - r.x) < r.hw && Math.abs(z - r.z) < r.hd); }
  roofAt(x: number, z: number) { let t = 0; for (const r of this.rects) if (Math.abs(x - r.x) < r.hw && Math.abs(z - r.z) < r.hd) t = Math.max(t, groundY(r.x, r.z) + r.h * 0.5); return t; }
  pois() { return [{ name: "Cathedral", ...EXTRA_SITES.cathedral }, { name: "University", ...EXTRA_SITES.campus }, { name: "Stock Exchange", ...EXTRA_SITES.exchange }, { name: "Cargo Port", x: this.px, z: this.tz }]; }

  private exchange() {
    const g = new THREE.Group(), P: THREE.BufferGeometry[] = [paint(box(58, 3, 56, 0, 0.6, 0), "#d9d6cc"), paint(box(52, 14, 48, 0, 3.6, 4), "#e4e1d8"), paint(box(54, 2, 50, 0, 17.6, 4), "#b9b5aa")];
    for (let i = 0; i < 8; i++) P.push(cyl(1.5, 14, -24.5 + i * 7, 3.6, -22, "#f1eee6"));
    P.push(paint(box(56, 2, 8, 0, 17.6, -22), "#cfcbbf"), paint(new THREE.CylinderGeometry(0.01, 14, 5, 3, 1).rotateX(Math.PI / 2).rotateY(Math.PI / 2).translate(0, 22, -23).toNonIndexed(), "#dcd8cc"));
    P.push(paint(box(22, 62, 22, 0, 19.6, 10), "#4c7e9c"), paint(box(23, 2, 23, 0, 81.6, 10), "#2f4757"), paint(box(0.8, 22, 0.8, 0, 83.6, 10), "#cfd6db"));
    for (let k = 1; k < 8; k++) P.push(paint(box(23, 0.5, 23, 0, 19.6 + k * 7.6, 10), "#9fc3d6"));
    const m = new THREE.Mesh(merge(P), vcMat()); g.add(m); this.place(g, EXTRA_SITES.exchange.x, EXTRA_SITES.exchange.z, 31, 30, 90);
  }
  private cathedral() {
    const g = new THREE.Group(), s = "#cbbfa6", d = "#8f8268", P: THREE.BufferGeometry[] = [];
    P.push(paint(box(22, 24, 54, 0, 0.6, 4), s), paint(box(46, 20, 15, 0, 0.6, 2), s), paint(box(24, 2, 56, 0, 24.6, 4), d), paint(box(48, 2, 17, 0, 20.6, 2), d));
    P.push(cone(18, 16, 0, 26.6, 4, d, 4), cone(7.5, 9, 0, 22.6, 2, d, 4));
    for (const x of [-9, 9]) P.push(paint(box(9, 44, 9, x, 0.6, -24), s), paint(box(10, 1.6, 10, x, 44.6, -24), d), cone(7.4, 24, x, 46.2, -24, "#6f7b83", 4));
    P.push(paint(new THREE.CylinderGeometry(4.4, 4.4, 0.8, 20).rotateX(Math.PI / 2).translate(0, 22, -28.6).toNonIndexed(), "#6aa6d6"), paint(box(5, 12, 0.8, 0, 0.6, -28.4), "#4a3c2a"));
    for (let i = 0; i < 4; i++) P.push(paint(box(2.2, 11, 0.6, -10.8, 6, -12 + i * 12), "#5d8fb8"), paint(box(2.2, 11, 0.6, 10.8, 6, -12 + i * 12), "#5d8fb8"));
    P.push(paint(box(0.7, 7, 0.7, 0, 42.6, 4), d), paint(box(3, 0.7, 0.7, 0, 46, 4), d));
    g.add(new THREE.Mesh(merge(P), vcMat())); this.place(g, EXTRA_SITES.cathedral.x, EXTRA_SITES.cathedral.z, 30, 34, 70);
  }
  private campus() {
    const g = new THREE.Group(), P: THREE.BufferGeometry[] = [paint(box(66, 0.5, 72, 0, 0.6, 0), "#6aa04c"), paint(box(66, 0.3, 6, 0, 1.0, 0), "#d9d2c2"), paint(box(6, 0.3, 72, 0, 1.0, 0), "#d9d2c2")];
    const hall = (x: number, z: number, w: number, d: number, h: number, c: string) => { P.push(paint(box(w, h, d, x, 0.6, z), c), paint(box(w + 1.2, 1.2, d + 1.2, x, 0.6 + h, z), "#7b4a3a")); for (let k = 1; k < h / 4; k++) P.push(paint(box(w + 0.2, 1.1, d + 0.2, x, 0.6 + k * 4, z), "#27323b")); };
    hall(-22, -26, 20, 16, 14, "#b86a4f"); hall(22, -26, 20, 16, 14, "#b86a4f"); hall(-22, 26, 20, 16, 16, "#c47f5f"); hall(22, 26, 20, 16, 12, "#b86a4f");
    P.push(paint(box(9, 36, 9, 0, 0.6, -28), "#c9b79a"), cone(7.5, 9, 0, 36.6, -28, "#41505a", 4), paint(box(9, 1.4, 9, 0, 33.6, -28), "#8a7c63"));
    P.push(cyl(9, 7, 0, 0.6, 30, "#d8d2c4", 24), paint(new THREE.SphereGeometry(9, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 7.6, 30).toNonIndexed(), "#6f9c8b"));
    for (const [x, z] of [[-12, -4], [12, 4], [-12, 8], [12, -8]]) P.push(cyl(0.5, 5, x, 0.8, z, "#5b432c", 6), paint(new THREE.SphereGeometry(3.2, 8, 6).translate(x, 7, z).toNonIndexed(), "#2f7a34"));
    const clk = new THREE.Mesh(new THREE.CircleGeometry(2.8, 20), new THREE.MeshBasicMaterial({ color: 0xfff4d0 })); clk.position.set(0, 29, -23.3); clk.rotation.y = Math.PI; this.clock = clk;
    g.add(new THREE.Mesh(merge(P), vcMat()), clk); this.place(g, EXTRA_SITES.campus.x, EXTRA_SITES.campus.z, 34, 37, 36);
  }
  /** cargo port: a quay built out over the water, container stacks, gantry cranes, moored ships and a freight train */
  private port() {
    const px = this.px, z0 = coastZ(px), tz = z0 + 34, g = new THREE.Group(); this.tz = tz; g.position.set(px, 0, 0);
    const P: THREE.BufferGeometry[] = [paint(box(320, 3.4, 76, 0, -0.4, tz), "#8d9296"), paint(box(320, 0.4, 3, 0, 3.0, tz - 33), "#e9c63a")];
    for (let x = -150; x <= 150; x += 30) for (const zz of [-34, 34]) P.push(cyl(1.4, 9, x, -9, tz + zz, "#5c6166", 8));
    for (const zz of [-22, -19.6]) P.push(paint(box(320, 0.3, 0.5, 0, 3.0, tz + zz), "#5a5048"));  // freight track
    const col = ["#c0392b", "#2c6fa8", "#d89b25", "#3b8a52", "#7a4ea0", "#d8d8d2", "#e27a3c"]; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let bx = -140; bx < 130; bx += 17) for (let bz = 0; bz < 3; bz++) { const n = 1 + Math.floor(rnd() * 4); for (let k = 0; k < n; k++) P.push(paint(box(14.4, 2.7, 2.7, bx + (rnd() - 0.5) * 1.2, 3 + k * 2.75, tz - 8 + bz * 3.1), col[Math.floor(rnd() * col.length)])); }
    P.push(paint(box(22, 8, 14, 135, 3, tz - 14), "#cfd3d6"), paint(box(22.4, 1, 14.4, 135, 11, tz - 14), "#3f4a54"));
    g.add(new THREE.Mesh(merge(P), vcMat()));
    for (const cx of [-60, 40]) { const cr = new THREE.Group(), C: THREE.BufferGeometry[] = [];
      for (const [dx, dz] of [[-9, -6], [9, -6], [-9, 6], [9, 6]]) C.push(paint(box(1.4, 30, 1.4, dx, 3, dz), "#e8a21a"));
      C.push(paint(box(22, 1.6, 15, 0, 33, 0), "#e8a21a"), paint(box(2, 2, 62, 0, 33.6, 8), "#d4891a"), paint(box(5, 3, 4, 0, 30.6, 20), "#444b52")); cr.add(new THREE.Mesh(merge(C), vcMat())); cr.position.set(cx, 0, tz); g.add(cr); this.cranes.push(cr); }
    for (const [sx, len, c] of [[-60, 130, "#2c4a6e"], [95, 96, "#7a2f2f"]] as const) {
      const sh = new THREE.Group(), S: THREE.BufferGeometry[] = [paint(box(len, 9, 24, 0, 0, 0), c), paint(box(len, 1.6, 24.4, 0, 8.6, 0), "#d9d4c8"), paint(box(len * 0.2, 12, 20, -len * 0.35, 9, 0), "#eceff1"), paint(box(len * 0.2, 4, 21, -len * 0.35, 21, 0), "#27323b"), cyl(1.8, 8, -len * 0.4, 21, 0, "#c0392b", 10)];
      for (let x = -len * 0.12; x < len * 0.42; x += 14.8) for (let k = 0; k < 3; k++) S.push(paint(box(14, 2.7, 2.7, x, 9 + k * 2.75, -6 + (k % 2) * 3), col[Math.floor(rnd() * col.length)]), paint(box(14, 2.7, 2.7, x, 9 + k * 2.75, 4 + (k % 2) * 3), col[Math.floor(rnd() * col.length)]));
      S.push(paint(new THREE.ConeGeometry(12, len * 0.14, 3).rotateZ(-Math.PI / 2).translate(len / 2 + len * 0.07, 4.5, 0).toNonIndexed(), c));
      sh.add(new THREE.Mesh(merge(S), vcMat())); sh.position.set(sx, 0.5, tz + 54); g.add(sh); this.ships.push({ g: sh, y: 0.5, ph: sx });
    }
    const T: THREE.BufferGeometry[] = [paint(box(14, 4.4, 3.2, 0, 0.4, 0), "#c0392b"), paint(box(5, 2.6, 3.2, 4, 4.8, 0), "#c0392b")];
    for (let i = 1; i <= 6; i++) T.push(paint(box(13, 0.8, 2.8, -i * 15, 0.4, 0), "#3a3f45"), paint(box(12.4, 2.7, 2.7, -i * 15, 1.2, 0), col[i % col.length]));
    this.train.add(new THREE.Mesh(merge(T), vcMat())); this.train.position.set(-120, 3.4, tz - 20.8); g.add(this.train);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.group.add(g);
  }
  /** smaller copies of the red suspension bridge across the river, between the road bridges */
  private reds: { g: THREE.Group; ph: number; cx: number; z: number }[] = [];
  private redBridges() {
    const orange = "#c8452d", cm = new THREE.MeshStandardMaterial({ color: 0xb23c26, roughness: 0.5, metalness: 0.4 });
    for (const z of [-520, -330, -70, 330, 430]) {
      const cx = riverX(z), hw = riverHW(z) + 6, S = Math.max(hw + 6, 26), R = 36, e0 = groundY(cx - S - R, z), e1 = groundY(cx + S + R, z), Y = Math.max(e0, e1, groundY(cx, z)) + 5.5, T = 22;
      const g = new THREE.Group(), P: THREE.BufferGeometry[] = [];
      const yAt = (x: number) => { const a = Math.abs(x); if (a <= S) return Y; const ye = (x < 0 ? e0 : e1) + 0.5; return Y + (ye - Y) * ((a - S) / R); };
      const SEG = 8, n = Math.round(((S + R) * 2) / SEG);
      for (let i = 0; i < n; i++) { const x = -(S + R) + SEG * (i + 0.5), y = yAt(x), sl = Math.atan2(yAt(x + 4) - yAt(x - 4), 8);
        const d = merge([paint(box(SEG + 0.1, 0.9, 10, 0, -0.9, 0), "#3a4148"), paint(box(SEG + 0.1, 1, 0.45, 0, -0.1, 4.7), "#9aa6b0"), paint(box(SEG + 0.1, 1, 0.45, 0, -0.1, -4.7), "#9aa6b0")]); const m = new THREE.Mesh(d, vcMat()); m.position.set(x, y, 0); m.rotation.z = sl; g.add(m);
        if (Math.abs(x) < S) for (const sz of [-5.4, 5.4]) { const t = Math.abs(x) / S, cy = Y + 4 + (T - 4) * t * t, h = cy - y; if (h > 0.5) P.push(paint(box(0.14, h, 0.14, x, y, sz), "#c9d0d6")); } }
      for (const sgn of [-1, 1]) { const tx = sgn * S; for (const sz of [-5.4, 5.4]) P.push(paint(box(2.2, T + Y - groundY(cx + tx, z) + 3, 2.2, tx, groundY(cx + tx, z) - 3, sz), orange)); P.push(paint(box(2.4, 1.8, 13.2, tx, Y + T - 3, 0), orange), paint(box(2.4, 1.8, 13.2, tx, Y + T * 0.55, 0), orange)); }
      for (const sgn of [-1, 1]) for (let a = S + 10; a < S + R; a += 14) { const x = sgn * a, y = yAt(x), base = groundY(cx + x, z) - 1; if (y - base > 1.5) P.push(paint(box(3.6, y - base - 1, 8, x, base, 0), "#a7b0b8")); }
      g.add(new THREE.Mesh(merge(P), vcMat()));
      for (const sz of [-5.4, 5.4]) { const pts: THREE.Vector3[] = []; for (let k = 0; k <= 8; k++) { const t = k / 8, x = -(S + R) + t * R; pts.push(new THREE.Vector3(x, yAt(x) + 1.5 + (Y + T - yAt(x)) * t, sz)); }
        for (let k = 1; k <= 16; k++) { const x = -S + (k / 16) * 2 * S, t = Math.abs(x) / S; pts.push(new THREE.Vector3(x, Y + 4 + (T - 4) * t * t, sz)); }
        for (let k = 0; k <= 8; k++) { const t = k / 8, x = S + t * R; pts.push(new THREE.Vector3(x, yAt(x) + 1.5 + (Y + T - yAt(x)) * (1 - t), sz)); }
        g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, "centripetal"), 90, 0.4, 6), cm)); }
      g.position.set(cx, 0, z); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.group.add(g); this.reds.push({ g, ph: z * 0.37, cx, z });
    }
  }
  private footbridges() {
    for (const z of [113, 215]) {
      const cx = riverX(z), hw = riverHW(z) + 8, ya = Math.max(groundY(cx - hw, z), groundY(cx + hw, z)) + 1.1, P: THREE.BufferGeometry[] = [];
      for (let i = 0; i < 24; i++) { const u = i / 24, x = cx - hw + u * hw * 2, y = ya + Math.sin(u * Math.PI) * 3.6, x2 = cx - hw + ((i + 1) / 24) * hw * 2; P.push(paint(new THREE.BoxGeometry(x2 - x + 0.05, 0.5, 3.4).translate((x + x2) / 2, y, z).toNonIndexed(), "#bdb7aa"), paint(new THREE.BoxGeometry(x2 - x + 0.05, 1, 0.2).translate((x + x2) / 2, y + 0.9, z - 1.6).toNonIndexed(), "#2f3b45"), paint(new THREE.BoxGeometry(x2 - x + 0.05, 1, 0.2).translate((x + x2) / 2, y + 0.9, z + 1.6).toNonIndexed(), "#2f3b45")); if (i % 4 === 0) P.push(paint(box(0.18, 4.2, 0.18, x, y, z + 1.7), "#2f3b45")); }
      const m = new THREE.Mesh(merge(P), vcMat()); m.castShadow = true; m.receiveShadow = true; this.group.add(m);
    }
  }
  update(dt: number) {
    this.t += dt;
    { const c = this.ctx, q = U.uQuake.value; for (const b of this.reds) { const quake = q.w > 0.05 ? Math.max(0, Math.min(1, q.w * 1.4 * (1 - Math.hypot(q.x - b.cx, q.y - b.z) / 2500))) : 0, e = Math.max(c.env.storm * 0.5, quake), a = 0.006 + 0.07 * e * e; b.g.rotation.z = Math.sin(this.t * (1.8 + e) + b.ph) * a; b.g.position.y = Math.sin(this.t * 2.6 + b.ph) * a * 14; } }
    for (const s of this.ships) s.g.position.y = s.y + Math.sin(this.t * 0.5 + s.ph) * 0.22, s.g.rotation.z = Math.sin(this.t * 0.4 + s.ph) * 0.006;
    this.cranes.forEach((c, i) => { c.position.x = (i ? 40 : -60) + Math.sin(this.t * 0.12 + i * 2) * 40; });
    this.trainX += this.trainDir * 6 * dt; if (this.trainX > 135) this.trainDir = -1; if (this.trainX < -120) this.trainDir = 1; this.train.position.x = this.trainX; this.train.rotation.y = this.trainDir > 0 ? 0 : Math.PI; this.train.position.x = this.trainX + (this.trainDir > 0 ? 0 : -90);
    if (this.clock) void this.clock;
  }
}
