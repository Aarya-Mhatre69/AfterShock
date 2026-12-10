import * as THREE from "three";
import { Calamity } from "./base";
import { groundY } from "../world/terrain";
import { clamp } from "../util";
import type { Ctx } from "../core";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gy = (x: number, z: number) => Math.max(0, groundY(clamp(x, -2600, 2600), clamp(z, -2600, 2600)));

/** A local blast: flash, fire and smoke plume, debris, and structural damage that falls off with distance. */
export function blast(c: Ctx, x: number, z: number, R: number, power = 1) {
  const y = gy(x, z);
  for (let k = 0; k < 60 * power; k++) { const a = Math.random() * 6.28, r = Math.random(); c.fire.emit({ x: x + Math.cos(a) * r * R * 0.2, y: y + 4 + Math.random() * R * 0.2, z: z + Math.sin(a) * r * R * 0.2, vx: Math.cos(a) * 16 * r, vy: 8 + Math.random() * 30, vz: Math.sin(a) * 16 * r, life: 1 + Math.random() * 1.4, s0: 24 + Math.random() * 24, s1: 70 + R * 0.5, r: 1, g: 0.55 + Math.random() * 0.3, b: 0.15, a: 1, drag: 0.8, buoy: 12 }); }
  for (let k = 0; k < 50 * power; k++) { const a = Math.random() * 6.28, r = Math.random(); c.smoke.emit({ x: x + Math.cos(a) * r * 14, y: y + 6 + Math.random() * 20, z: z + Math.sin(a) * r * 14, vx: Math.cos(a) * 5 * r, vy: 14 + Math.random() * 30, vz: Math.sin(a) * 5 * r, life: 8 + Math.random() * 10, s0: 24, s1: 90 + R * 0.6, r: 0.1, g: 0.09, b: 0.09, a: 0.7, drag: 0.35, buoy: 1.2 }); }
  for (let k = 0; k < 24 * power; k++) c.debris.spawn(x + (Math.random() - 0.5) * 10, y + 4, z + (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 70, 14 + Math.random() * 36, (Math.random() - 0.5) * 70, 0.6 + Math.random() * 1.6);
  c.rig.shake = Math.max(c.rig.shake, 2.2 * power); c.audio.crash(0.8 * power);
  for (const b of c.city.buildings) {
    const r = Math.hypot(b.x - x, b.z - z); if (r > R * 1.6) continue; const s = c.view.state[b.id]; if (s.collapse !== 0) continue;
    const p = Math.pow(R / Math.max(r, R * 0.25), 1.6) * (1 / b.capacity) * (1 + 1.2 / Math.max(1, b.floors / 6)) * power;
    s.damage = Math.min(1.1, s.damage + p * 0.8); c.view.setAttr(b.id, "aDamage", Math.min(1, s.damage));
    if (s.damage >= 1 || r < R * 0.3) c.destruction.begin(b.id, b.x - x, b.z - z, "blast", "pancake"); else if (p > 0.3 && Math.random() < 0.6) c.fires.ignite(b.id);
  }
}

/** A passenger jet loses power on approach and ploughs into the city: impact fireball, fuel fire spreading through the blocks. */
export class PlaneCrash extends Calamity {
  readonly id = "plane"; readonly name = "Plane Crash"; readonly icon = "P"; readonly category = "manmade" as const; hue = 200;
  readonly blurb = "An airliner loses both engines on approach and comes down over the city. Impact fireball, burning fuel and a debris field.";
  needsEpicenter = true;
  params = [{ key: "fuel", label: "Fuel on board", min: 0.3, max: 2, step: 0.1, value: 1, format: (v: number) => `${Math.round(v * 100)}%` }];
  private plane: THREE.Mesh | null = null; private t = 0; private from = new THREE.Vector3(); private to = new THREE.Vector3(); private hit = false;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.hit = false; this.elapsed = 0;
    const e = c.epicenter ?? c.city.downtown, a = rnd(0, 6.28);
    this.to.set(e.x, gy(e.x, e.z) + 6, e.z); this.from.set(e.x + Math.cos(a) * 1500, 420, e.z + Math.sin(a) * 1500);
    const geo = (c.sys.structures.airport.constructor as unknown as { planeGeo(): THREE.BufferGeometry }).planeGeo();
    this.plane = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })); this.plane.scale.setScalar(1.6); this.plane.castShadow = true; c.scene.add(this.plane);
    c.log("MAYDAY: flight KB-218 reports dual engine failure on approach", "alert"); c.banner("AIRLINER IN DISTRESS", 3000); c.audio.start(); c.alertLevel = Math.max(c.alertLevel, 2);
    c.rig.flyTo(new THREE.Vector3(e.x, 80, e.z), 560, (a * 180) / Math.PI + 90, 18, 3);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    const e = c.epicenter ?? c.city.downtown; this.hazard = { x: e.x, z: e.z, r: 260 };
    if (!this.hit && this.plane) {
      const u = clamp(this.t / 11, 0, 1), k = u * u * (3 - 2 * u * 0.6), p = this.from.clone().lerp(this.to, k), d = this.to.clone().sub(this.from);
      this.plane.position.copy(p); this.plane.rotation.set(0, Math.atan2(-d.z, d.x), 0.9 * Math.sin(this.t * 1.7) * (1 - u) - 0.5 * u); this.plane.rotation.order = "YXZ";
      c.fire.emit({ x: p.x, y: p.y, z: p.z, vx: 0, vy: 0, vz: 0, life: 1.4, s0: 6, s1: 30, r: 0.2, g: 0.2, b: 0.2, a: 0.7, drag: 0.5, buoy: 0 });
      if (u >= 1) { this.hit = true; c.scene.remove(this.plane); this.plane = null; const f = this.p("fuel"); blast(c, this.to.x, this.to.z, 70 * f, 1.5 * f); c.env.flash = 0.8; c.banner("IMPACT", 2500); c.log("The aircraft hits the city: burning fuel and a debris field", "alert");
        for (const id of c.fires.near(this.to.x, this.to.z, 140 * f)) if (Math.random() < 0.6) c.fires.ignite(id); }
    }
    if (this.hit && this.t > 40 && c.fires.fires.size === 0) { this.running = false; this.hazard = null; }
  }
  stop() { this.running = false; this.hazard = null; if (this.plane) { this.ctx.scene.remove(this.plane); this.plane = null; } }
  reset() { this.stop(); }
  status() { return this.hit ? `${this.ctx.fires.fires.size} fires` : "descending"; }
}

/** A corroded gas main goes up block after block along one street. */
export class GasChain extends Calamity {
  readonly id = "gaschain"; readonly name = "Gas Main Chain"; readonly icon = "G"; readonly category = "manmade" as const; hue = 28;
  readonly blurb = "A ruptured gas main ignites and the explosions run down the street one after another, shattering every block on the line.";
  needsEpicenter = true;
  params = [{ key: "len", label: "Length", min: 200, max: 1400, step: 50, value: 700, unit: "m", format: (v: number) => `${v} m` }, { key: "pace", label: "Blast interval", min: 0.15, max: 1.2, step: 0.05, value: 0.4, unit: "s", format: (v: number) => `${v.toFixed(2)} s` }];
  private pts: { x: number; z: number }[] = []; private i = 0; private t = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.i = 0; this.t = 0; this.elapsed = 0; this.pts = [];
    const e = c.epicenter ?? c.city.downtown, dx = Math.abs(e.x - c.city.xs.reduce((b, l) => (Math.abs(l.pos - e.x) < Math.abs(b - e.x) ? l.pos : b), 1e9)), dz = Math.abs(e.z - c.city.zs.reduce((b, l) => (Math.abs(l.pos - e.z) < Math.abs(b - e.z) ? l.pos : b), 1e9));
    const alongZ = dx < dz, lineX = c.city.xs.reduce((b, l) => (Math.abs(l.pos - e.x) < Math.abs(b - e.x) ? l.pos : b), 1e9), lineZ = c.city.zs.reduce((b, l) => (Math.abs(l.pos - e.z) < Math.abs(b - e.z) ? l.pos : b), 1e9), sgn = Math.random() < 0.5 ? 1 : -1;
    for (let d = 0; d <= this.p("len"); d += 45) this.pts.push(alongZ ? { x: lineX, z: e.z + sgn * d } : { x: e.x + sgn * d, z: lineZ });
    c.log("Gas main rupture: ignition at the first valve chamber", "alert"); c.banner("GAS MAIN EXPLOSIONS", 3000); c.audio.start(); c.alertLevel = Math.max(c.alertLevel, 3);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    while (this.i < this.pts.length && this.t > this.i * this.p("pace")) { const q = this.pts[this.i++]; blast(c, q.x, q.z, 34, 0.7); this.hazard = { x: q.x, z: q.z, r: 200 }; }
    if (this.i >= this.pts.length && this.t > this.pts.length * this.p("pace") + 25) { this.running = false; this.hazard = null; c.log("The gas line has burnt out", "info"); }
  }
  stop() { this.running = false; this.hazard = null; }
  status() { return `${this.i}/${this.pts.length} blasts`; }
}

/** The tallest tower near the click fails at its base and topples across the neighbouring blocks. */
export class TowerCollapse extends Calamity {
  readonly id = "tower"; readonly name = "Tower Collapse"; readonly icon = "T"; readonly category = "manmade" as const; hue = 340;
  readonly blurb = "A faulty high-rise loses its core and topples. A dust cloud rolls down the street and neighbouring buildings are crushed.";
  needsEpicenter = true;
  private t = 0; private id2 = -1; private ex = 0; private ez = 0; private fell = false;
  start() {
    const c = this.ctx; this.stop(); const e = c.epicenter ?? c.city.downtown; let best = -1, bf = 0;
    for (const b of c.city.buildings) { if (Math.hypot(b.x - e.x, b.z - e.z) > 320 || c.view.state[b.id].collapse !== 0) continue; if (b.floors > bf) { bf = b.floors; best = b.id; } }
    if (best < 0) { c.log("No tower close enough to the target", "warn"); return; }
    this.running = true; this.t = 0; this.id2 = best; this.fell = false; this.elapsed = 0; const b = c.city.buildings[best]; this.ex = b.x; this.ez = b.z;
    c.log(`Inspectors report cracks across the core of the ${b.floors}-storey tower`, "alert"); c.banner("STRUCTURAL FAILURE", 3000); c.audio.start(); c.alertLevel = Math.max(c.alertLevel, 2);
    c.rig.flyTo(new THREE.Vector3(b.x, 60, b.z), 420, rnd(0, 360), 16, 3);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; this.hazard = { x: this.ex, z: this.ez, r: 220 };
    const b = c.city.buildings[this.id2]; c.rig.shake = Math.max(c.rig.shake, Math.min(1.6, this.t * 0.12));
    if (!this.fell && this.t > 7) { this.fell = true; const a = rnd(0, 6.28); c.destruction.begin(b.id, Math.cos(a), Math.sin(a), "core failure", "topple");
      setTimeout(() => { if (!this.running) return; blast(c, this.ex + Math.cos(a) * b.floors * 1.6, this.ez + Math.sin(a) * b.floors * 1.6, 40 + b.floors * 0.8, 0.9); }, 3800); }
    if (this.t > 60) { this.running = false; this.hazard = null; }
  }
  stop() { this.running = false; this.hazard = null; }
  status() { return this.fell ? "collapsing" : `cracking ${Math.round(clamp(this.t / 7, 0, 1) * 100)}%`; }
}

/** A metro train leaves the viaduct: crash on the street below, fire, and the whole network suspended. */
export class MetroCrash extends Calamity {
  readonly id = "metro"; readonly name = "Metro Derailment"; readonly icon = "M"; readonly category = "manmade" as const; hue = 270;
  readonly blurb = "A train is derailed by a failed switch, falls from the elevated viaduct onto the street and burns. Every line is suspended.";
  needsEpicenter = false;
  private t = 0; private x = 0; private z = 0;
  start() {
    const c = this.ctx, m = c.sys.metro; this.stop(); const tr = (m.markers() as { x: number; z: number; c: string }[]).filter((q) => q.c === "#ffffff"); if (!tr.length) return;
    const q = tr[Math.floor(Math.random() * tr.length)]; this.x = q.x; this.z = q.z; this.t = 0; this.running = true; this.elapsed = 0; m.forceHalt = true;
    c.log("Metro control: train lost on the viaduct, all services stopped", "alert"); c.banner("METRO DERAILMENT", 3000); c.audio.start(); c.alertLevel = Math.max(c.alertLevel, 2);
    c.rig.flyTo(new THREE.Vector3(this.x, 20, this.z), 300, rnd(0, 360), 22, 3);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; this.hazard = { x: this.x, z: this.z, r: 180 };
    if (this.t > 3 && this.t - dt <= 3) { blast(c, this.x, this.z, 46, 1.1); for (const id of c.fires.near(this.x, this.z, 80)) c.fires.ignite(id); c.log("Carriages fall onto the street: fire and trapped passengers", "alert"); }
    if (this.t > 70 && c.fires.fires.size === 0) { this.running = false; this.hazard = null; }
  }
  stop() { this.running = false; this.hazard = null; const m = this.ctx.sys.metro; if (m) m.forceHalt = false; }
  reset() { this.stop(); }
  status() { return this.t < 3 ? "train leaving the rails" : `${this.ctx.fires.fires.size} fires`; }
}
