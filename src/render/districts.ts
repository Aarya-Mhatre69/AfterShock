import * as THREE from "three";
import type { Ctx } from "../core";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

const gy = (x: number, z: number) => Math.max(0, groundY(x, z));
const nong = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
const mesh = (g: THREE.BufferGeometry[]) => Object.assign(new THREE.Mesh(merge(g.map(nong)), vcMat()), { castShadow: true, receiveShadow: true });
const label = (text: string, w: number, h: number, bg: string, fg = "#fff") => {
  const cv = document.createElement("canvas"); cv.width = 512; cv.height = Math.round((512 * h) / w); const c = cv.getContext("2d")!; c.fillStyle = bg; c.fillRect(0, 0, 512, cv.height); c.fillStyle = fg; c.font = `700 ${Math.round(cv.height * 0.6)}px sans-serif`; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(text, 256, cv.height * 0.54, 490);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, side: THREE.DoubleSide }));
};
export type Site = { x: number; z: number; hw: number; hd: number };
/** blocks given over to non-central development (centres and half-sizes inside the street grid) */
export const SITES: Record<string, Site> = {
  fair: { x: 880, z: 315, hw: 38, hd: 40 }, conA: { x: 127, z: -94, hw: 36, hd: 40 }, conB: { x: 508, z: 10, hw: 40, hd: 36 },
  school1: { x: -230, z: -283, hw: 34, hd: 44 }, school2: { x: 398, z: -388, hw: 36, hd: 34 }, school3: { x: 613, z: 215, hw: 30, hd: 34 },
  park1: { x: -428, z: -283, hw: 32, hd: 44 }, park2: { x: 1061, z: 113, hw: 40, hd: 40 }, park3: { x: -906, z: 113, hw: 34, hd: 40 },
  lot1: { x: -230, z: 10, hw: 34, hd: 34 }, lot2: { x: 880, z: -94, hw: 38, hd: 40 },
};

/** Fairground, construction sites with cranes that raise towers, schools, parks and parking lots in the outer districts. */
export class Districts {
  readonly group = new THREE.Group(); private rects: { x: number; z: number; hw: number; hd: number; top: number }[] = [];
  private anim: ((dt: number, t: number) => void)[] = []; private t = 0;
  constructor(private c: Ctx) {
    this.fair(SITES.fair); this.site(SITES.conA, 14, 7.5); this.site(SITES.conB, 6, 12);
    this.school(SITES.school1, 0); this.school(SITES.school2, 1); this.school(SITES.school3, 2);
    this.park(SITES.park1, 0); this.park(SITES.park2, 1); this.park(SITES.park3, 2); this.lot(SITES.lot1, 0); this.lot(SITES.lot2, 1);
    c.scene.add(this.group);
  }
  private pad(s: Site, col: string) { let lo = 1e9, hi = -1e9; for (const a of [-1, 0, 1]) for (const b of [-1, 0, 1]) { const g = gy(s.x + a * s.hw, s.z + b * s.hd); lo = Math.min(lo, g); hi = Math.max(hi, g); } return { y: hi + 0.2, g: paint(box(s.hw * 2, hi - lo + 1.7, s.hd * 2, s.x, lo - 1.5, s.z), col) }; }
  private sign(text: string, w: number, h: number, bg: string, fg: string, x: number, y: number, z: number, ry = 0) { const m = label(text, w, h, bg, fg); m.position.set(x, y, z); m.rotation.y = ry; this.group.add(m); }
  blocked(x: number, z: number) { for (const r of this.rects) if (Math.abs(x - r.x) < r.hw + 1 && Math.abs(z - r.z) < r.hd + 1) return true; return false; }
  roofAt(x: number, z: number) { let h = 0; for (const r of this.rects) if (Math.abs(x - r.x) < r.hw + 0.5 && Math.abs(z - r.z) < r.hd + 0.5) h = Math.max(h, r.top); return h; }
  markers() { return [SITES.fair, SITES.conA, SITES.conB].map((s) => ({ x: s.x, z: s.z, c: "#ffb347", r: 3 })).concat([SITES.school1, SITES.school2, SITES.school3].map((s) => ({ x: s.x, z: s.z, c: "#ffe45c", r: 2.6 }))); }

  // ------------------------------------------------------------------ fair
  private fair(s: Site) {
    const P = this.pad(s, "#b7b09a"), y = P.y, g: THREE.BufferGeometry[] = [P.g], { x, z } = s;
    g.push(paint(box(14, 0.4, 3, x - 22, y, z + 36), "#c9473f"), paint(box(1, 8, 1, x - 28, y, z + 36), "#e9edf0"), paint(box(1, 8, 1, x - 16, y, z + 36), "#e9edf0"), paint(box(14, 1.4, 1.2, x - 22, y + 8, z + 36), "#f0b429"));
    const cols = ["#d9473f", "#f0b429", "#3a8fd0", "#58b45d"];
    for (let k = 0; k < 6; k++) { const tx = x - 28 + (k % 3) * 14, tz = z + 14 + Math.floor(k / 3) * 12; g.push(paint(box(7, 3, 6, tx, y, tz), cols[k % 4]), paint(new THREE.ConeGeometry(5.6, 3.2, 4).rotateY(Math.PI / 4).translate(tx + 3.5, y + 4.6, tz + 3), cols[(k + 1) % 4])); }
    for (let k = 0; k < 4; k++) g.push(paint(new THREE.CylinderGeometry(0.2, 0.2, 7, 6).translate(x + 22 + (k % 2) * 6, y + 3.5, z + 6 + Math.floor(k / 2) * 6), "#3a4048"), paint(new THREE.SphereGeometry(1, 8, 6).translate(x + 22 + (k % 2) * 6, y + 7.4, z + 6 + Math.floor(k / 2) * 6), cols[k]));
    this.group.add(mesh(g));
    // ferris wheel
    const R = 15, wy = y + R + 2.5, wg = new THREE.Group(), wp = [paint(new THREE.TorusGeometry(R, 0.35, 6, 40).toNonIndexed(), "#e9edf0"), paint(new THREE.TorusGeometry(R * 0.55, 0.2, 6, 28).toNonIndexed(), "#d0d6db")];
    for (let k = 0; k < 12; k++) wp.push(paint(new THREE.CylinderGeometry(0.1, 0.1, R * 2, 4).rotateZ((k * Math.PI) / 6).toNonIndexed(), "#cfd5da"));
    wg.add(new THREE.Mesh(merge(wp), vcMat())); const gon: THREE.Object3D[] = [];
    for (let k = 0; k < 12; k++) { const a = (k * Math.PI * 2) / 12, gd = mesh([paint(box(2.2, 1.7, 2.4, -1.1, -1.9, -1.2), cols[k % 4]), paint(box(2.6, 0.2, 2.8, -1.3, -0.2, -1.4), "#2f353b")]); gd.position.set(Math.cos(a) * R, Math.sin(a) * R, 0); wg.add(gd); gon.push(gd); }
    const root = new THREE.Group(); root.position.set(x - 12, wy, z - 14); root.add(wg, mesh([paint(new THREE.CylinderGeometry(0.5, 0.7, R + 3, 6).rotateZ(0.3).translate(-3.2, -(R + 3) / 2, 2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 3, 6).rotateZ(-0.3).translate(3.2, -(R + 3) / 2, 2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 3, 6).rotateZ(0.3).translate(-3.2, -(R + 3) / 2, -2.4), "#6f7a84"), paint(new THREE.CylinderGeometry(0.5, 0.7, R + 3, 6).rotateZ(-0.3).translate(3.2, -(R + 3) / 2, -2.4), "#6f7a84")])); this.group.add(root);
    this.anim.push((dt) => { wg.rotation.z -= dt * 0.14; gon.forEach((q) => (q.rotation.z = -wg.rotation.z)); });
    // carousel
    const car = new THREE.Group(); car.position.set(x + 20, y + 0.3, z - 20); const cp = [paint(new THREE.CylinderGeometry(7, 7, 0.6, 20).translate(0, 0.3, 0), "#c9473f"), paint(new THREE.CylinderGeometry(0.6, 0.6, 7, 8).translate(0, 3.5, 0), "#f0b429"), paint(new THREE.ConeGeometry(8, 3.4, 20).translate(0, 8.7, 0), "#e8e0d0")];
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; cp.push(paint(box(0.9, 1.4, 2.2, Math.cos(a) * 5, 1, Math.sin(a) * 5), cols[k % 4]), paint(new THREE.CylinderGeometry(0.12, 0.12, 5.2, 4).translate(Math.cos(a) * 5, 3.4, Math.sin(a) * 5), "#f0b429")); }
    car.add(mesh(cp)); this.group.add(car); this.anim.push((dt) => (car.rotation.y += dt * 0.7));
    // roller coaster
    const pts: THREE.Vector3[] = []; for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2, rr = 27 + Math.sin(a * 3) * 5; pts.push(new THREE.Vector3(x + 6 + Math.cos(a) * rr * 0.9, y + 3 + (Math.sin(a * 2 + 1) * 0.5 + 0.5) * 12 + Math.max(0, Math.sin(a * 3)) * 4, z + 6 + Math.sin(a) * rr * 0.6 + 8)); }
    const cv = new THREE.CatmullRomCurve3(pts, true, "centripetal"), trk = [paint(new THREE.TubeGeometry(cv, 160, 0.4, 5, true).toNonIndexed(), "#c9473f"), paint(new THREE.TubeGeometry(cv, 160, 0.2, 4, true).toNonIndexed(), "#e9edf0")];
    for (let k = 0; k < 40; k++) { const p = cv.getPointAt(k / 40); trk.push(paint(new THREE.CylinderGeometry(0.3, 0.3, p.y - y, 5).translate(p.x, y + (p.y - y) / 2, p.z), "#8a939b")); }
    this.group.add(mesh(trk)); const cart = mesh([paint(box(2.4, 1, 1.8, -1.2, 0, -0.9), "#f0b429"), paint(box(2.4, 1, 1.8, -4, 0, -0.9), "#58b45d"), paint(box(2.4, 1, 1.8, -6.8, 0, -0.9), "#3a8fd0")]); this.group.add(cart);
    let u = 0; this.anim.push((dt) => { u = (u + dt * 0.035) % 1; const p = cv.getPointAt(u), q = cv.getPointAt((u + 0.004) % 1); cart.position.copy(p).add(new THREE.Vector3(0, 0.9, 0)); cart.lookAt(q.x, q.y + 0.9, q.z); cart.rotateY(-Math.PI / 2); });
    this.sign("KESTREL FAIR", 14, 2.2, "#c9473f", "#ffe9a8", x - 22, y + 10, z + 36.2);
    this.rects.push({ x: x - 12, z: z - 14, hw: 4, hd: 4, top: y + 30 });
  }

  // ------------------------------------------------------------------ construction sites
  private site(s: Site, floors: number, speed: number) {
    const P = this.pad(s, "#a79770"), y = P.y, { x, z } = s, g: THREE.BufferGeometry[] = [P.g, paint(box(14, 0.5, 8, x + s.hw - 18, y, z + s.hd - 12), "#d6b74a")];
    for (let k = 0; k < 4; k++) g.push(paint(box(3, 2.4, 2.4, x - s.hw + 6 + k * 4, y, z + s.hd - 8), ["#c9473f", "#3a8fd0", "#f0b429", "#58b45d"][k]), paint(new THREE.CylinderGeometry(2, 2.6, 1.6, 8).translate(x + s.hw - 8, y + 0.8, z - s.hd + 8 + k * 0.01), "#9a8a66"));
    g.push(paint(box(6, 3, 3.2, x - s.hw + 8, y, z - s.hd + 8), "#f0b429"), paint(box(2.6, 1.4, 1.8, x - s.hw + 3, y, z - s.hd + 8), "#2f353b")); this.group.add(mesh(g));
    this.sign("SITE - KEEP OUT", 9, 1.4, "#f0b429", "#14202c", x, y + 3.2, z + s.hd - 1);
    const fw = 22, fd = 18, fh = 4, core = mesh([paint(box(8, 1, 8, x, 0, z), "#8e949a")]); core.geometry.translate(0, 0.5, 0); core.scale.y = 0.01; core.position.y = y; this.group.add(core);
    const slabs: THREE.Object3D[] = [], facades: THREE.Object3D[] = [];
    for (let f = 0; f < floors; f++) {
      const fy = y + f * fh, sk = [paint(box(fw, 0.7, fd, x, fy + fh - 0.7, z), "#a3a9ae")]; for (const a of [-1, 1]) for (const b of [-1, 1]) sk.push(paint(box(0.9, fh - 0.7, 0.9, x + a * (fw / 2 - 0.5), fy, z + b * (fd / 2 - 0.5)), "#b9bfc4"));
      const sm = mesh(sk); sm.visible = false; this.group.add(sm); slabs.push(sm);
      const fa = mesh([paint(box(fw - 0.6, fh - 0.8, 0.25, x, fy, z + fd / 2 - 0.4), "#6fb0d6"), paint(box(fw - 0.6, fh - 0.8, 0.25, x, fy, z - fd / 2 + 0.4), "#6fb0d6"), paint(box(0.25, fh - 0.8, fd - 0.6, x + fw / 2 - 0.4, fy, z), "#6fb0d6"), paint(box(0.25, fh - 0.8, fd - 0.6, x - fw / 2 + 0.4, fy, z), "#6fb0d6")]); fa.visible = false; this.group.add(fa); facades.push(fa);
    }
    // tower crane
    const H = floors * fh + 16, cx = x + fw / 2 + 8, cz = z, crane = new THREE.Group(), jib = new THREE.Group(); crane.position.set(cx, y, cz);
    crane.add(mesh([paint(box(2.2, H, 2.2, -1.1, 0, -1.1), "#f0b429"), paint(box(3.2, 1.2, 3.2, -1.6, 0, -1.6), "#555d65")]));
    jib.position.y = H; jib.add(mesh([paint(box(46, 1.4, 1.6, -10, 0, -0.8), "#f0b429"), paint(box(2.6, 2.6, 2.6, -2.6, 1.4, -1.3), "#e9edf0"), paint(box(5, 3, 3, -16, -0.8, -1.5), "#6b7078"), paint(box(0.5, 6, 0.5, 4, 1.4, -0.25), "#f0b429"), paint(box(0.2, 12, 0.2, 24, -12, -0.1), "#2f353b"), paint(box(1.6, 1.2, 1.2, 23.2, -13, -0.6), "#c9473f")]));
    crane.add(jib); this.group.add(crane); this.anim.push((dt, t) => { jib.rotation.y = Math.sin(t * 0.1) * 1.8 + 0.7; const prog = Math.min(floors, 1 + t / speed + (floors > 8 ? 0 : 0)); core.scale.y = Math.max(0.01, (prog * fh) - 1); slabs.forEach((m, i) => (m.visible = i + 1 <= Math.floor(prog))); facades.forEach((m, i) => (m.visible = i + 3 <= Math.floor(prog))); });
    this.rects.push({ x, z, hw: fw / 2 + 1, hd: fd / 2 + 1, top: y + floors * fh });
  }

  // ------------------------------------------------------------------ schools
  private school(s: Site, v: number) {
    const P = this.pad(s, "#a9b09a"), y = P.y, { x, z } = s, g: THREE.BufferGeometry[] = [P.g], brick = ["#b5614a", "#c58b4f", "#8d6f5a"][v];
    g.push(paint(box(s.hw * 1.5, 8, 14, x, y, z - s.hd + 14), brick), paint(box(s.hw * 1.5 + 1, 0.8, 15, x, y + 8, z - s.hd + 14), "#4a525a"), paint(box(s.hw * 1.5, 1.2, 14.1, x, y + 3.5, z - s.hd + 14), "#e6e0d0"), paint(box(s.hw * 1.5, 1.2, 14.1, x, y + 6, z - s.hd + 14), "#e6e0d0"));
    g.push(paint(box(16, 9, 18, x + s.hw - 12, y, z - s.hd + 30), "#c9cfd4"), paint(box(8, 3, 4, x, y, z - s.hd + 22), "#e6e0d0"), paint(new THREE.CylinderGeometry(0.15, 0.2, 14).translate(x - s.hw + 6, y + 7, z + 6), "#d2d6da"));
    // playground: field with markings, swings, slide
    g.push(paint(box(s.hw * 1.4, 0.15, 24, x, y, z + 12), "#4d9a46"), paint(box(0.3, 0.2, 22, x, y + 0.15, z + 12), "#f2f4f5"), paint(box(10, 0.2, 0.3, x - 5, y + 0.15, z + 1.3), "#f2f4f5"));
    for (let k = 0; k < 2; k++) g.push(paint(box(0.3, 4, 0.3, x + 18 + k * 6, y, z + 6), "#c9473f"), paint(box(6.3, 0.3, 0.3, x + 18, y + 4, z + 6), "#c9473f"), paint(box(0.3, 3.4, 0.3, x + 18 + k * 6, y, z + 12), "#c9473f"));
    g.push(paint(box(2, 2.4, 3.6, x + 30, y, z + 20), "#3a8fd0"), paint(new THREE.BoxGeometry(1.4, 0.2, 4.6).rotateX(0.5).translate(x + 30, y + 1.2, z + 24).toNonIndexed(), "#f0b429"));
    for (let k = 0; k < 2; k++) g.push(paint(box(2.5, 2.8, 9, x - s.hw + 8 + k * 4, y, z + s.hd - 14), "#f2c230"), paint(box(2.55, 0.5, 9.05, x - s.hw + 8 + k * 4, y + 1.1, z + s.hd - 14), "#1b1b1b"));
    this.group.add(mesh(g)); this.sign(["WILLOW ELEMENTARY", "HARBOUR HIGH", "ST. ANNE'S SCHOOL"][v], 16, 1.8, "#f4efe0", "#2c3a4a", x, y + 6, z - s.hd + 6.95);
    this.rects.push({ x, z: z - s.hd + 14, hw: s.hw * 0.75, hd: 7.5, top: y + 8 }, { x: x + s.hw - 12, z: z - s.hd + 30, hw: 8, hd: 9, top: y + 9 });
  }

  // ------------------------------------------------------------------ parks
  private park(s: Site, v: number) {
    const P = this.pad(s, "#5d9c4d"), y = P.y, { x, z } = s, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(s.hw * 2 - 4, 0.12, 3.4, x, y, z), "#d9cfb6"), paint(box(3.4, 0.12, s.hd * 2 - 4, x, y, z), "#d9cfb6"));
    const ring = new THREE.RingGeometry(14, 16.5, 36).rotateX(-Math.PI / 2).translate(x, y + 0.14, z); g.push(paint(ring.toNonIndexed(), "#d9cfb6"));
    g.push(paint(new THREE.CylinderGeometry(9, 9.6, 0.5, 28).translate(x, y + 0.05, z), "#3f87b5"), paint(new THREE.TorusGeometry(9.3, 0.4, 5, 28).rotateX(Math.PI / 2).translate(x, y + 0.4, z).toNonIndexed(), "#aab2b9"));
    if (v === 1) for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g.push(paint(new THREE.CylinderGeometry(0.4, 0.4, 3.6, 8).translate(x + Math.cos(a) * 20, y + 1.8, z + Math.sin(a) * 20), "#8a939b"), paint(new THREE.CylinderGeometry(0.1, 0.1, 6, 5).translate(x + Math.cos(a) * 20, y + 5.5, z + Math.sin(a) * 20), "#d9cfb6")); }
    else { g.push(paint(new THREE.ConeGeometry(5, 2.6, 6).translate(x + 22, y + 6.3, z - 22), "#c9473f")); for (let k = 0; k < 6; k++) { const a = (k * Math.PI) / 3; g.push(paint(new THREE.CylinderGeometry(0.2, 0.2, 5, 5).translate(x + 22 + Math.cos(a) * 4.3, y + 2.5, z - 22 + Math.sin(a) * 4.3), "#e9edf0")); } g.push(paint(new THREE.CylinderGeometry(4.6, 4.6, 0.5, 6).translate(x + 22, y + 0.25, z - 22), "#cfc7b8")); }
    for (let k = 0; k < 7; k++) { const a = (k * Math.PI * 2) / 7 + 0.4; g.push(paint(box(2.4, 0.5, 0.8, x + Math.cos(a) * 12, y + 0.4, z + Math.sin(a) * 12), "#8a5a35")); }
    const tr: THREE.BufferGeometry[] = []; for (let k = 0; k < 36; k++) { const a = k * 2.399, r = 18 + (k % 5) * 3.5 + 7, px = x + Math.cos(a) * r * (s.hw / 36), pz = z + Math.sin(a) * r * (s.hd / 36) * 1.2; if (Math.abs(px - x) > s.hw - 3 || Math.abs(pz - z) > s.hd - 3) continue; const h = 5 + (k % 4); tr.push(paint(new THREE.CylinderGeometry(0.35, 0.5, h, 6).translate(px, y + h / 2, pz), "#6b4a2f"), paint(new THREE.SphereGeometry(2.6 + (k % 3) * 0.5, 8, 6).translate(px, y + h + 1.5, pz), ["#3f8f43", "#4fa04a", "#2f7d44"][k % 3])); }
    this.group.add(mesh(g.concat(tr)));
  }

  // ------------------------------------------------------------------ parking lots
  private lot(s: Site, v: number) {
    const P = this.pad(s, "#4a4f55"), y = P.y, { x, z } = s, g: THREE.BufferGeometry[] = [P.g];
    const cols = Math.floor((s.hw * 2 - 8) / 3.4), rows = [-s.hd + 10, s.hd - 16]; const slots: THREE.Vector3[] = [];
    for (const rz of rows) for (let k = 0; k < cols; k++) { const sx = x - s.hw + 6 + k * 3.4; g.push(paint(box(0.14, 0.05, 5.4, sx - 1.7, y, rz), "#e9edf0")); if (Math.random() < 0.72) slots.push(new THREE.Vector3(sx, y + 0.05, rz + 2.6)); }
    g.push(paint(box(0.14, 0.05, 5.4, x + s.hw - 6 + 1.7, y, rows[0]), "#e9edf0"));
    if (v === 0) { // multi-storey car park
      const by = y, bx = x, bz = z; for (let f = 0; f < 4; f++) g.push(paint(box(30, 0.6, 14, bx, by + f * 3.2 + 2.6, bz), "#9aa1a8")); for (const a of [-1, 1]) for (const b of [-1, 0, 1]) for (let f = 0; f < 4; f++) g.push(paint(box(0.7, 2.6, 0.7, bx + a * 14.5, by + f * 3.2, bz + b * 6.5), "#b3b9be"));
      g.push(paint(box(30, 0.5, 0.5, bx, by + 3.2 * 3 + 3.2, bz - 6.9), "#2e3943")); this.rects.push({ x: bx, z: bz, hw: 15, hd: 7, top: by + 13 });
    }
    this.group.add(mesh(g)); this.sign("PARKING", 8, 1.4, "#1b4fb5", "#fff", x, y + 5, z - s.hd + 1);
    const cg = merge([paint(box(4.4, 1.1, 1.9, 0, 0.3, 0), "#ffffff"), paint(box(2.3, 0.9, 1.7, -0.2, 1.4, 0), "#1f2a33")].map(nong)), im = new THREE.InstancedMesh(cg, vcMat(), slots.length), col = new THREE.Color(), m4 = new THREE.Matrix4(), pal = ["#c9473f", "#3a8fd0", "#e9edf0", "#2f353b", "#58b45d", "#f0b429", "#8a939b"];
    slots.forEach((p, i) => { m4.makeRotationY(Math.PI / 2).setPosition(p); im.setMatrixAt(i, m4); im.setColorAt(i, col.set(pal[(i * 7 + v) % pal.length])); }); im.castShadow = true; this.group.add(im);
  }

  update(dt: number) { this.t += dt; for (const a of this.anim) a(dt, this.t); }
  reset() {}
}
