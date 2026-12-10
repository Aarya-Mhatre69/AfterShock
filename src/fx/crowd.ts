import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ctx } from "../core";
import { HALF } from "../config";
import { U } from "../render/shared";
import { groundY, riverDist } from "../world/terrain";
import { rng } from "../util";

interface Person { axis: 0 | 1; line: number; s: number; dir: 1 | -1; off: number; state: 0 | 1 | 2 | 3; x: number; z: number; ph: number; fall: number }
// state: 0 walking, 1 fleeing, 2 safe, 3 casualty

/** Pedestrians who stroll until a disaster hits, then run away from it along the streets. Counts survivors and casualties. */
export class Crowd {
  readonly group = new THREE.Group();
  readonly N = 760;
  private ppl: Person[] = []; private mesh: THREE.InstancedMesh; private seed = 5; private chk = 0; private ci = 0;
  hazard: { x: number; z: number; r: number } | null = null;
  get fleeing() { let n = 0; for (const p of this.ppl) if (p.state === 1) n++; return n; }
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private qf = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(2, 2, 2); private up = new THREE.Vector3(0, 1, 0); private col = new THREE.Color();

  constructor(private ctx: Ctx) {
    const box = (w: number, h: number, d: number, y: number, c: string) => { const g = new THREE.BoxGeometry(w, h, d).translate(0, y + h / 2, 0).toNonIndexed(), cc = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = cc.r; a[i + 1] = cc.g; a[i + 2] = cc.b; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
    const geo = mergeGeometries([box(0.5, 0.8, 0.32, 0.55, "#ffffff"), box(0.4, 0.55, 0.28, 0, "#2c3540"), box(0.3, 0.3, 0.3, 1.35, "#e0b99c")])!;
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), this.N); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
    this.group.add(this.mesh); ctx.scene.add(this.group); this.reset();
  }

  private place(p: Person) {
    const ln = (p.axis === 0 ? this.ctx.city.xs : this.ctx.city.zs)[p.line], o = ln.hw + 1.4 + p.off;
    if (p.axis === 0) { p.x = ln.pos + o; p.z = p.s; } else { p.x = p.s; p.z = ln.pos + o; }
  }
  private ok(p: Person) { return Math.abs(p.x) < HALF - 10 && Math.abs(p.z) < HALF - 10 && groundY(p.x, p.z) > 1 && riverDist(p.x, p.z) > 4; }

  reset() {
    const r = rng(this.seed = 91), c = this.ctx.city, pal = ["#c9d3dc", "#8fa6b8", "#d9d2c5", "#6b7f93", "#a9b8a8", "#d8c0b5", "#4f6578", "#e2e5e8"];
    this.ppl = [];
    for (let i = 0; i < this.N; i++) {
      let tries = 0, p: Person;
      do { const axis = (r() < 0.5 ? 0 : 1) as 0 | 1, lines = axis === 0 ? c.xs : c.zs; p = { axis, line: Math.floor(r() * lines.length), s: (r() * 2 - 1) * 1000 + (axis === 0 ? 300 : 0), dir: r() < 0.5 ? 1 : -1, off: r() * 1.2, state: 0, x: 0, z: 0, ph: r() * 6.28, fall: 0 }; this.place(p); tries++; } while (!this.ok(p) && tries < 30);
      if (!this.ok(p)) { p.s = 0; this.place(p); }
      this.ppl.push(p); this.mesh.setColorAt(i, this.col.set(pal[Math.floor(r() * pal.length)]));
    }
    this.mesh.instanceColor!.needsUpdate = true; this.chk = 0; this.write(0);
  }

  update(dt: number) {
    const c = this.ctx, hz = this.hazard, q = U.uQuake.value;
    for (let i = 0; i < this.N; i++) {
      const p = this.ppl[i]; if (p.state >= 2) { if (p.state === 3 && p.fall < 1) p.fall = Math.min(1, p.fall + dt * 3); continue; }
      let sp = 1.2;
      if (hz) {
        const d = Math.hypot(p.x - hz.x, p.z - hz.z);
        const warn = !!c.sys.defend?.sirenAt(p.x, p.z);
        if (p.state === 0 && d < hz.r * (warn ? 1.8 : 1)) { p.state = 1; if (warn) c.sys.defend.alerted++; }
        if (p.state === 1) {
          sp = warn ? 5.8 : 4.6;
          const away = p.axis === 0 ? (p.z - hz.z) : (p.x - hz.x); const want = away >= 0 ? 1 : -1; if (want !== p.dir && Math.random() < dt * 3) p.dir = want;
          if (d > hz.r * 1.05 || Math.abs(p.x) > HALF - 40 || Math.abs(p.z) > HALF - 40) { p.state = 2; c.stats.evacuated++; continue; }
        }
      } else if (p.state === 1) p.state = 0;
      p.s += p.dir * sp * dt;
      this.place(p);
      if (!this.ok(p)) { p.s -= p.dir * sp * dt; p.dir = (p.dir * -1) as 1 | -1; this.place(p); }
    }
    // hazard checks, staggered
    this.chk -= dt;
    if (this.chk <= 0) {
      this.chk = 0.05; const per = Math.ceil(this.N / 8);
      for (let k = 0; k < per; k++) {
        const i = this.ci; this.ci = (this.ci + 1) % this.N; const p = this.ppl[i]; if (p.state >= 2) continue;
        let dead = false;
        for (const id of c.fires.near(p.x, p.z, 26)) {
          const b = c.city.buildings[id], s = c.view.state[id], d = Math.hypot(b.x - p.x, b.z - p.z);
          if (s.collapse === 1 && d < 10 + Math.min(b.h, 60) * 0.3) { dead = true; break; }
          if (s.fire > 0 && s.fire < 1.5 && d < 14 && Math.random() < 0.2) { dead = true; break; }
        }
        if (!dead && c.flood.active && c.flood.depthAt(p.x, p.z) > 0.8) dead = true;
        if (!dead && q.w > 0.2) { const d = Math.hypot(p.x - q.x, p.z - q.y); if (d < q.z && q.z - d < 90 && d < 650) dead = true; }
        const tor = c.calamities.get("tornado") as unknown as { running: boolean; pos: { x: number; z: number; R: number } } | undefined;
        if (!dead && tor?.running && Math.hypot(p.x - tor.pos.x, p.z - tor.pos.z) < tor.pos.R * 0.8) dead = true;
        const pl = c.sys.plume as { x: number; z: number; r: number } | null | undefined; if (!dead && pl && Math.hypot(p.x - pl.x, p.z - pl.z) < pl.r * 0.75 && Math.random() < 0.12) dead = true;
        if (dead && c.sys.defend?.sirenAt(p.x, p.z) && Math.random() < 0.65) dead = false;
        if (dead) { p.state = 3; p.fall = 0; c.stats.casualties++; }
      }
    }
    this.write(dt);
  }

  private write(dt: number) {
    const t = performance.now() * 0.001; void dt;
    for (let i = 0; i < this.N; i++) {
      const p = this.ppl[i], y = Math.max(0, groundY(p.x, p.z));
      const run = p.state === 1, bob = p.state === 3 || p.state === 2 ? 0 : Math.abs(Math.sin(t * (run ? 9 : 4) + p.ph)) * (run ? 0.18 : 0.06);
      this.p.set(p.x, y + bob, p.z);
      const yaw = p.axis === 0 ? (p.dir > 0 ? 0 : Math.PI) : (p.dir > 0 ? Math.PI / 2 : -Math.PI / 2);
      this.q.setFromAxisAngle(this.up, yaw);
      if (p.state === 3) { this.qf.setFromAxisAngle(new THREE.Vector3(1, 0, 0), -1.5 * p.fall); this.q.multiply(this.qf); }
      this.s.setScalar(p.state === 2 ? 0.0001 : 2); this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
