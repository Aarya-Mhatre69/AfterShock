import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { clamp, smoothstep } from "../util";
import { groundY } from "../world/terrain";

interface Rock { x: number; z: number; sx: number; sy: number; sz: number; t: number; dur: number; big: boolean; ox: number; oz: number; done: boolean; delay: number }

/** A meteor strike: one big impactor plus a scatter of fragments. */
export class Meteor extends Calamity {
  readonly id = "meteor"; readonly name = "Meteor Strike"; readonly icon = "M"; readonly category = "natural" as const;
  readonly blurb = "A blazing impactor and fragments rain down.";
  needsEpicenter = true;
  params = [{ key: "size", label: "Impactor size", min: 1, max: 5, step: 0.5, value: 3, format: (v: number) => `${v.toFixed(1)}x` }];
  private rocks: Rock[] = []; private t = 0; private ex = 0; private ez = 0; private front = -1; private ft = 0; private R = 300; private done = new Set<number>();
  private ball!: THREE.Mesh; private ring!: THREE.Mesh; private ringMat!: THREE.MeshBasicMaterial; private root = new THREE.Group();
  private ballMat!: THREE.MeshBasicMaterial;

  init() {
    this.ballMat = new THREE.MeshBasicMaterial({ color: 0xffb060, fog: false });
    this.ball = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), this.ballMat);
    this.ringMat = new THREE.MeshBasicMaterial({ color: 0xffd7a0, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.96, 1, 96).rotateX(-Math.PI / 2), this.ringMat);
    this.root.add(this.ball, this.ring); this.root.visible = false; this.ball.visible = false; this.ring.visible = false; this.ctx.scene.add(this.root);
  }

  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.done.clear(); this.front = -1; this.rocks = [];
    const e = c.epicenter ?? { x: 60, z: 260 }; this.ex = e.x; this.ez = e.z; const sz = this.p("size"); this.R = 150 * sz + 120;
    const ang = Math.random() * 6.28, hx = Math.cos(ang), hz = Math.sin(ang);
    this.rocks.push({ x: this.ex, z: this.ez, sx: this.ex - hx * 2600, sy: 2400, sz: this.ez - hz * 2600, t: 0, dur: 4.2, big: true, ox: hx, oz: hz, done: false, delay: 0 });
    for (let k = 0; k < 7 + sz * 2; k++) { const a = Math.random() * 6.28, r = 200 + Math.random() * 650, x = this.ex + Math.cos(a) * r, z = this.ez + Math.sin(a) * r;
      this.rocks.push({ x, z, sx: x - hx * 1500, sy: 1400, sz: z - hz * 1500, t: 0, dur: 1.6 + Math.random() * 0.8, big: false, ox: hx, oz: hz, done: false, delay: 0.5 + Math.random() * 5.5 }); }
    this.root.visible = true; this.ball.visible = true; c.banner("INCOMING", 3000); c.log("Meteor strike inbound", "alert"); c.audio.start(); c.alertLevel = 2;
    c.rig.flyTo(new THREE.Vector3(this.ex, 120, this.ez), 2300, 200, 18, 3.6);
  }

  private impact(r: Rock) {
    const c = this.ctx, gy = Math.max(0, groundY(r.x, r.z)), sz = r.big ? this.p("size") : 0.5;
    r.done = true;
    for (let k = 0; k < (r.big ? 160 : 40); k++) { const a = Math.random() * 6.28, s = Math.random(); c.fire.emit({ x: r.x + Math.cos(a) * s * 20, y: gy + 8, z: r.z + Math.sin(a) * s * 20, vx: Math.cos(a) * 40 * s, vy: 12 + Math.random() * 50, vz: Math.sin(a) * 40 * s, life: 1.2 + Math.random() * 1.6, s0: 30 + 20 * sz, s1: 110 + 60 * sz, r: 1, g: 0.5 + Math.random() * 0.3, b: 0.12, a: 1, drag: 0.8, buoy: 12 }); }
    for (let k = 0; k < (r.big ? 180 : 40); k++) { const a = Math.random() * 6.28; c.smoke.emit({ x: r.x + Math.cos(a) * 25, y: gy + 10, z: r.z + Math.sin(a) * 25, vx: Math.cos(a) * 22, vy: 15 + Math.random() * 40, vz: Math.sin(a) * 22, life: 10 + Math.random() * 10, s0: 40, s1: 140 + 40 * sz, r: 0.15, g: 0.13, b: 0.12, a: 0.75, drag: 0.35, buoy: 1.2 }); }
    for (let k = 0; k < (r.big ? 90 : 18); k++) c.debris.spawn(r.x, gy + 5, r.z, (Math.random() - 0.5) * 140, 30 + Math.random() * 90, (Math.random() - 0.5) * 140, 0.8 + Math.random() * 2.2);
    c.audio.thunder(r.big ? 1 : 0.6); c.rig.shake = Math.max(c.rig.shake, r.big ? 10 : 3); c.env.flash = Math.max(c.env.flash, r.big ? 1 : 0.5);
    if (r.big) { this.front = 0; this.ft = 0; this.ring.position.set(r.x, gy + 3, r.z); this.ring.visible = true; c.slowmo = 0.3; c.banner("IMPACT", 2200); c.log(`Impact at ${Math.round(r.x)}, ${Math.round(r.z)} m`, "alert"); }
    else for (const id of c.fires.near(r.x, r.z, 90)) { const b = c.city.buildings[id], s = c.view.state[id]; if (s.collapse !== 0) continue; if (Math.hypot(b.x - r.x, b.z - r.z) < 55 || b.h < 25) c.destruction.begin(id, b.x - r.x, b.z - r.z, "meteorite fragment", "pancake"); else c.fires.ignite(id); }
  }

  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    let flying = false;
    for (const r of this.rocks) {
      if (r.done || this.t < r.delay) continue; r.t += dt; const u = clamp(r.t / r.dur, 0, 1), e = u * u, gy = Math.max(0, groundY(r.x, r.z));
      const x = r.sx + (r.x - r.sx) * e, y = r.sy + (gy - r.sy) * e, z = r.sz + (r.z - r.sz) * e;
      for (let k = 0; k < (r.big ? 12 : 4); k++) { const j = Math.random() * 0.05; c.fire.emit({ x: x - r.ox * j * 900 + (Math.random() - 0.5) * 6, y: y + j * 900 * 0.8, z: z - r.oz * j * 900 + (Math.random() - 0.5) * 6, life: 0.7, s0: r.big ? 70 : 22, s1: 6, r: 1, g: 0.55, b: 0.2, a: 0.9, drag: 0.2, buoy: 0 }); }
      if (r.big) { flying = true; this.ball.position.set(x, y, z); this.ball.scale.setScalar(26 + 9 * this.p("size")); c.smoke.emit({ x, y, z, life: 8, s0: 60, s1: 220, r: 0.35, g: 0.3, b: 0.28, a: 0.5, drag: 0.3, buoy: 0.5 }); }
      if (u >= 1) { this.impact(r); if (r.big) this.ball.visible = false; }
    }
    void flying;
    // shock front from the big impact
    if (this.front >= 0) {
      this.ft += dt; this.front = 480 * this.ft; const R = this.R * 2.3;
      this.ring.scale.setScalar(Math.max(1, this.front)); this.ringMat.opacity = 0.9 * (1 - smoothstep(1.5, 4.5, this.ft));
      U.uQuake.value.set(this.ex, this.ez, this.front, clamp(1 - this.ft / 4, 0, 1));
      if (this.ft > 1.5) c.slowmo = 1;
      for (const b of c.city.buildings) {
        if (this.done.has(b.id)) continue; const r = Math.hypot(b.x - this.ex, b.z - this.ez); if (r > this.front) continue; this.done.add(b.id);
        const s = c.view.state[b.id]; if (s.collapse !== 0 || r > R) continue;
        const load = Math.pow(1 - r / R, 1.3) * 2.4 / b.capacity;
        s.damage = Math.min(1.2, s.damage + load); c.view.setAttr(b.id, "aDamage", Math.min(1, s.damage));
        if (r < this.R || s.damage >= 1) c.destruction.begin(b.id, b.x - this.ex, b.z - this.ez, "meteor blast", r < this.R * 1.8 ? "topple" : undefined);
        if (r < R * 0.8 && Math.random() < 0.5) c.fires.ignite(b.id);
      }
      if (this.ft > 12) { this.running = false; this.ring.visible = false; U.uQuake.value.w = 0; c.log("The sky clears. Fires and ruin remain.", "info"); }
    } else if (this.t > 40) this.running = false;
  }

  stop() { this.running = false; this.rocks = []; this.front = -1; this.root.visible = false; this.ball.visible = false; this.ring.visible = false; U.uQuake.value.set(0, 0, 0, 0); this.ctx.slowmo = 1; }
  status() { return this.running ? (this.front >= 0 ? `shock front ${Math.round(this.front)} m` : "incoming") : "idle"; }
}
