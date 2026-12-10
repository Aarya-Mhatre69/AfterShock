import * as THREE from "three";
import type { Ctx } from "../core";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

const gy = (x: number, z: number) => groundY(x, z);
const nong = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

/** A real working waterfront: seawall and promenade with lamps and palms, piers with a Ferris wheel, a marina and moored boats. */
export class Waterfront {
  readonly group = new THREE.Group(); private wheel = new THREE.Group(); private gondolas: THREE.Object3D[] = []; private boats: { m: THREE.Object3D; y: number; p: number }[] = [];
  constructor(private ctx: Ctx) {
    // trace the shoreline: first sea cell south of the city for every x
    const shore: { x: number; z: number }[] = [];
    for (let x = -1250; x <= 1250; x += 10) { let sz = -1; for (let z = 260; z < 1400; z += 3) { if (gy(x, z) < 0.3) { sz = z; break; } } if (sz > 0 && gy(x, sz - 10) > 0.25 && gy(x, sz - 10) < 2.2) shore.push({ x, z: sz }); }
    const runs: { x: number; z: number }[][] = []; let cur: { x: number; z: number }[] = [];
    for (const p of shore) { const l = cur[cur.length - 1]; if (l && (Math.abs(p.z - l.z) > 16 || p.x - l.x > 12)) { if (cur.length > 8) runs.push(cur); cur = []; } cur.push(p); } if (cur.length > 8) runs.push(cur);
    const g: THREE.BufferGeometry[] = [], lamps: THREE.BufferGeometry[] = [], palms: THREE.BufferGeometry[] = []; const Y = 1.25; let lampN = 0, palmN = 0;
    for (const run of runs) {
      for (let i = 0; i < run.length - 1; i++) {
        const a = run[i], b = run[i + 1], len = Math.hypot(b.x - a.x, b.z - a.z) + 0.3, ang = -Math.atan2(b.z - a.z, b.x - a.x), mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
        const seg = (w: number, h: number, off: number, dy: number, col: string) => paint(new THREE.BoxGeometry(len, h, w).rotateY(ang).translate(mx + Math.sin(ang) * off * 0 , dy, mz - off).toNonIndexed(), col);
        g.push(seg(2.2, 3.2, 1.2, Y - 1.6 - 0.1, "#7c858d"), seg(8.5, 0.5, 6.4, Y - 0.25, "#cfc7b8"), seg(0.9, 0.5, 2.6, Y + 0.15, "#9d9588"));
        g[g.length - 1].translate(0, 0, 0);
        if (i % 4 === 0) { const x = a.x, z = a.z - 3.3; lamps.push(paint(new THREE.CylinderGeometry(0.12, 0.16, 5.5, 6).translate(x, Y + 2.75, z), "#2c343b"), paint(new THREE.SphereGeometry(0.42, 8, 6).translate(x, Y + 5.6, z), "#fff3c8")); lampN++; }
        if (i % 3 === 1 && palmN < 260) { const x = a.x + 2, z = a.z - 9.5, h = 6 + (i % 5) * 0.5; const trunk = new THREE.CylinderGeometry(0.22, 0.34, h, 6).translate(x, Y + h / 2, z); palms.push(paint(trunk, "#7a5c3a")); for (let f = 0; f < 6; f++) { const fr = new THREE.ConeGeometry(0.55, 4.2, 4).rotateZ(Math.PI / 2 + 0.5).rotateY((f * Math.PI) / 3).translate(x, Y + h, z); palms.push(paint(fr, "#3f8f43")); } palmN++; }
      }
      // stepped sand-to-seawall apron at both ends
    }
    this.group.add(Object.assign(new THREE.Mesh(merge(g.map(nong)), vcMat()), { castShadow: true, receiveShadow: true }));
    if (lamps.length) this.group.add(new THREE.Mesh(merge(lamps.map(nong)), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: 0x403828 })));
    if (palms.length) this.group.add(new THREE.Mesh(merge(palms.map(nong)), vcMat()));
    // piers: choose points along the longest runs
    const piers: { x: number; z: number }[] = []; for (const run of runs) { if (run.length < 30) continue; for (const k of [0.2, 0.55, 0.85]) { const p = run[Math.floor(run.length * k)]; if (piers.every((q) => Math.abs(q.x - p.x) > 230)) piers.push(p); } }
    piers.slice(0, 6).forEach((p, idx) => this.pier(p.x, p.z, idx));
    this.marina(runs);
    ctx.scene.add(this.group);
  }

  private pier(x: number, z0: number, idx: number) {
    const L = 120 + (idx % 3) * 30, g: THREE.BufferGeometry[] = [], Y = 1.5;
    const mz = z0 - 6 + L / 2; g.push(paint(box(9, 0.8, L, x, Y - 0.8, mz), "#a8835a"), paint(box(0.3, 1, L, x - 4.4, Y, mz), "#e9edf0"), paint(box(0.3, 1, L, x + 4.4, Y, mz), "#e9edf0"));
    for (let k = 0; k <= L; k += 12) g.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 6, 8).translate(x - 3.5, -1.5, z0 - 6 + k), "#5b4a38"), paint(new THREE.CylinderGeometry(0.5, 0.5, 6, 8).translate(x + 3.5, -1.5, z0 - 6 + k), "#5b4a38"));
    const ez = z0 - 6 + L; g.push(paint(box(30, 0.8, 26, x, Y - 0.8, ez + 5), "#b0905f"));
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 6, 8).translate(x + sx * 13, -1.5, ez + 5 + sz * 10), "#5b4a38"));
    if (idx % 2 === 0) { // pavilion
      g.push(paint(box(10, 4.2, 8, x - 7, Y, ez + 6), "#f2efe8"), paint(box(11.5, 0.6, 9.5, x - 7, Y + 4.2, ez + 6), "#c9473f"));
    } else { // fishing huts + lamps
      for (let k = 0; k < 3; k++) g.push(paint(box(4, 3, 4, x - 8 + k * 8, Y, ez + 6), k % 2 ? "#3f78b3" : "#d8793a"), paint(box(4.6, 0.4, 4.6, x - 8 + k * 8, Y + 3, ez + 6), "#2f353b"));
    }
    this.group.add(Object.assign(new THREE.Mesh(merge(g.map(nong)), vcMat()), { castShadow: true }));
    if (idx === 0) this.ferris(x + 14, ez + 6, Y);
    // moored boats
    for (let k = 0; k < 3; k++) this.boat(x + (k % 2 ? 11 : -11) + (k > 1 ? 3 : 0), z0 + 20 + k * 30, k % 2 ? 0.1 : -0.1);
  }

  private ferris(x: number, z: number, Y: number) {
    const R = 17, g: THREE.BufferGeometry[] = [paint(new THREE.TorusGeometry(R, 0.35, 6, 40).toNonIndexed(), "#e9edf0"), paint(new THREE.TorusGeometry(R * 0.55, 0.22, 6, 28).toNonIndexed(), "#d0d6db")];
    for (let k = 0; k < 12; k++) g.push(paint(new THREE.CylinderGeometry(0.1, 0.1, R * 2, 4).rotateZ((k * Math.PI) / 6).toNonIndexed(), "#cfd5da"));
    g.push(paint(new THREE.CylinderGeometry(1.2, 1.2, 2, 10).rotateX(Math.PI / 2).toNonIndexed(), "#c9473f"));
    this.wheel.add(new THREE.Mesh(merge(g.map(nong)), vcMat()));
    const cols = ["#e25c4b", "#f0b429", "#3fa7d6", "#6bbf59"];
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI * 2) / 12, gd = new THREE.Mesh(merge([paint(box(2.2, 1.7, 2.4, -1.1, -1.9, -1.2), cols[k % 4]), paint(box(2.6, 0.2, 2.8, -1.3, -0.2, -1.4), "#2f353b")].map(nong)), vcMat()); gd.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); this.wheel.add(gd); this.gondolas.push(gd); }
    const sup = merge([paint(new THREE.CylinderGeometry(0.5, 0.7, R + 4, 6).rotateZ(0.32).translate(-3.5, -(R + 4) / 2 + 1, 2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 4, 6).rotateZ(-0.32).translate(3.5, -(R + 4) / 2 + 1, 2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 4, 6).rotateZ(0.32).translate(-3.5, -(R + 4) / 2 + 1, -2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 4, 6).rotateZ(-0.32).translate(3.5, -(R + 4) / 2 + 1, -2.4), "#6f7a84")].map(nong));
    const root = new THREE.Group(); root.position.set(x, Y + R + 3, z); root.rotation.y = Math.PI / 2; root.add(this.wheel, new THREE.Mesh(sup, vcMat())); this.group.add(root);
  }

  private boat(x: number, z: number, yaw: number, big = false) {
    const s = big ? 1.6 : 1, hull = ["#f4f6f7", "#f4f6f7", "#2f5b8c", "#c9473f"][Math.floor(Math.random() * 4)];
    const m = new THREE.Mesh(merge([paint(box(2.6 * s, 1.1 * s, 8 * s, -1.3 * s, -0.3, -4 * s), hull), paint(box(2.7 * s, 0.25, 8.05 * s, -1.35 * s, 0.3, -4 * s), "#a8835a"), paint(box(1.8 * s, 1.1 * s, 2.4 * s, -0.9 * s, 0.8, -3.4 * s), "#e9edf0"), paint(box(0.12, 6 * s, 0.12, -0.06, 0.8, -2 * s), "#cfd5da")].map(nong)), vcMat());
    m.position.set(x, 0.1, z); m.rotation.y = yaw; m.castShadow = true; this.group.add(m); this.boats.push({ m, y: 0.1, p: Math.random() * 6 });
  }

  private marina(runs: { x: number; z: number }[][]) {
    const run = runs.reduce((b, r) => (r.length > b.length ? r : b), runs[0]); if (!run) return; const p = run[Math.floor(run.length * 0.7)], g: THREE.BufferGeometry[] = [];
    g.push(paint(box(70, 0.7, 4, p.x - 35, 0.9, p.z + 6), "#a8835a"));
    for (let k = 0; k < 5; k++) { const fx = p.x - 32 + k * 15; g.push(paint(box(2.2, 0.6, 30, fx, 0.9, p.z + 8), "#b48e62")); for (let q = 0; q < 2; q++) this.boat(fx + (q ? 4.2 : -4.2), p.z + 16 + (k % 2) * 6 + q * 8, Math.PI * (q ? 0.02 : -0.02), k === 2);
      g.push(paint(new THREE.CylinderGeometry(0.25, 0.25, 3, 6).translate(fx - 1, -0.3, p.z + 36), "#5b4a38")); }
    const hut = [paint(box(14, 4, 9, p.x - 52, 1.25, p.z - 8), "#f2efe8"), paint(box(15.5, 0.6, 10.5, p.x - 52.7, 5.25, p.z - 8.7), "#3f78b3")]; g.push(...hut);
    this.group.add(Object.assign(new THREE.Mesh(merge(g.map(nong)), vcMat()), { castShadow: true }));
  }

  update(dt: number) {
    this.wheel.rotation.z -= dt * 0.12; for (const gd of this.gondolas) gd.rotation.z = -this.wheel.rotation.z;
    const t = performance.now() * 0.001; for (const b of this.boats) { b.m.position.y = b.y + Math.sin(t * 0.9 + b.p) * 0.12; b.m.rotation.z = Math.sin(t * 0.7 + b.p) * 0.025; }
  }
}
