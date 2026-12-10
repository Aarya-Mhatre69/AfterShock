import * as THREE from "three";
import { Calamity } from "./base";
import { blast } from "./incidents";
import { groundY } from "../world/terrain";
import { clamp } from "../util";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gy = (x: number, z: number) => Math.max(0, groundY(clamp(x, -2600, 2600), clamp(z, -2600, 2600)));

interface Missile { m: THREE.Group; from: THREE.Vector3; to: THREE.Vector3; t0: number; T: number; done: boolean; apex: number }

/** A salvo of ballistic missiles rises out of the sea, arcs over the harbour and comes down across the target district. */
export class MissileStrike extends Calamity {
  readonly id = "missile"; readonly name = "Missile Strike"; readonly icon = "R"; readonly category = "manmade" as const; hue = 8;
  readonly blurb = "Air-raid sirens, then a salvo of missiles arcs in from the sea. Each warhead levels a block; the barrage walks across the district.";
  needsEpicenter = true;
  params = [
    { key: "n", label: "Missiles", min: 2, max: 30, step: 1, value: 12, format: (v: number) => `${v}` },
    { key: "spread", label: "Target spread", min: 80, max: 700, step: 20, value: 320, unit: "m", format: (v: number) => `${v} m` },
  ];
  private ms: Missile[] = []; private t = 0; private geo: THREE.BufferGeometry | null = null; private hits = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.hits = 0; this.elapsed = 0;
    const e = c.epicenter ?? c.city.downtown, n = this.p("n"), S = this.p("spread");
    const g = new THREE.CylinderGeometry(0.7, 0.7, 9, 8).rotateZ(Math.PI / 2), nose = new THREE.ConeGeometry(0.7, 2.6, 8).rotateZ(-Math.PI / 2).translate(5.6, 0, 0);
    this.geo = new THREE.BufferGeometry().copy(g); const mat = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.4, metalness: 0.5 });
    for (let i = 0; i < n; i++) {
      const m = new THREE.Group(); m.add(new THREE.Mesh(g, mat), new THREE.Mesh(nose, new THREE.MeshStandardMaterial({ color: 0xc9473f }))); m.scale.setScalar(2.4); m.visible = false; c.scene.add(m);
      const a = rnd(0, 6.28), r = Math.sqrt(Math.random()) * S, tx = e.x + Math.cos(a) * r, tz = e.z + Math.sin(a) * r;
      this.ms.push({ m, from: new THREE.Vector3(tx + rnd(-500, 500), 0, 1500 + rnd(0, 400)), to: new THREE.Vector3(tx, gy(tx, tz), tz), t0: 3 + i * rnd(0.35, 0.9), T: rnd(6, 8), done: false, apex: rnd(500, 800) });
    }
    c.log(`Air defence: ${n} inbound ballistic tracks, impact in seconds`, "alert"); c.banner("MISSILE LAUNCH DETECTED", 3500); c.audio.start(); c.alertLevel = 3;
    c.rig.flyTo(new THREE.Vector3(e.x, 40, e.z), 900, 200, 24, 3.5);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; const e = c.epicenter ?? c.city.downtown; this.hazard = { x: e.x, z: e.z, r: this.p("spread") + 220 };
    let live = 0;
    for (const k of this.ms) {
      if (k.done) continue; live++; const u = (this.t - k.t0) / k.T; if (u < 0) continue; k.m.visible = true;
      const x = k.from.x + (k.to.x - k.from.x) * u, z = k.from.z + (k.to.z - k.from.z) * u, y = 8 + (k.to.y - 8) * u + Math.sin(Math.PI * Math.min(1, u)) * k.apex;
      const dx = (k.to.x - k.from.x), dz = (k.to.z - k.from.z), dy = (k.to.y - k.from.y) + Math.cos(Math.PI * u) * Math.PI * k.apex;
      k.m.position.set(x, y, z); k.m.rotation.order = "YZX"; k.m.rotation.y = Math.atan2(-dz, dx); k.m.rotation.z = Math.atan2(dy, Math.hypot(dx, dz));
      c.fire.emit({ x, y, z, vx: 0, vy: 0, vz: 0, life: 0.5, s0: 14, s1: 4, r: 1, g: 0.65, b: 0.25, a: 0.95, drag: 0.5, buoy: 0 });
      c.smoke.emit({ x, y, z, vx: rnd(-1, 1), vy: rnd(0, 1.5), vz: rnd(-1, 1), life: 6, s0: 8, s1: 40, r: 0.85, g: 0.85, b: 0.87, a: 0.45, drag: 0.4, buoy: 0.2 });
      if (u >= 1) { k.done = true; k.m.visible = false; c.scene.remove(k.m); this.hits++; blast(c, k.to.x, k.to.z, 52, 1.2); c.env.flash = Math.max(c.env.flash, 0.5); }
    }
    if (!live && this.t > 8) { this.running = false; this.hazard = null; c.log(`Barrage over: ${this.hits} impacts. Fires and collapses continue.`, "info"); }
  }
  stop() { this.running = false; this.hazard = null; for (const k of this.ms) this.ctx.scene.remove(k.m); this.ms = []; }
  reset() { this.stop(); }
  status() { return `${this.hits}/${this.ms.length} impacts`; }
}

/** Aerosolised pathogen released at several points. The cloud spreads, then the outbreak keeps growing for minutes. */
export class Bioweapon extends Calamity {
  readonly id = "bio"; readonly name = "Bioweapon"; readonly icon = "B"; readonly category = "manmade" as const; hue = 110;
  readonly blurb = "Canisters release a pathogen aerosol at several points. A sickly green cloud spreads district by district and people drop in the streets.";
  needsEpicenter = true;
  params = [
    { key: "sites", label: "Release sites", min: 1, max: 6, step: 1, value: 3, format: (v: number) => `${v}` },
    { key: "wind", label: "Wind", min: 0, max: 12, step: 1, value: 4, unit: "m/s", format: (v: number) => `${v} m/s` },
  ];
  private pts: { x: number; z: number }[] = []; private t = 0; r = 0; private dx = 1; private dz = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.elapsed = 0; const e = c.epicenter ?? c.city.downtown, a = rnd(0, 6.28); this.dx = Math.cos(a); this.dz = Math.sin(a);
    this.pts = [{ x: e.x, z: e.z }]; for (let i = 1; i < this.p("sites"); i++) { const b = rnd(0, 6.28), r = rnd(250, 650); this.pts.push({ x: e.x + Math.cos(b) * r, z: e.z + Math.sin(b) * r }); }
    c.fires.windX = this.dx * this.p("wind") * 0.3; c.fires.windZ = this.dz * this.p("wind") * 0.3;
    c.banner("BIOLOGICAL ATTACK", 3500); c.log(`Aerosol release detected at ${this.pts.length} sites: hazmat teams requested`, "alert"); c.audio.start(); c.alertLevel = 3;
    c.rig.flyTo(new THREE.Vector3(e.x, 30, e.z), 1000, 200, 30, 3.5);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; const w = this.p("wind");
    this.r = Math.min(560, 20 + this.t * 5) * (this.t > 240 ? Math.max(0, 1 - (this.t - 240) / 60) : 1); const drift = Math.min(this.t, 240) * w * 0.35;
    const lead = this.pts[0]; this.hazard = { x: lead.x + this.dx * drift, z: lead.z + this.dz * drift, r: this.r + 260 }; c.sys.plume = { x: lead.x + this.dx * drift, z: lead.z + this.dz * drift, r: this.r };
    for (const p of this.pts) for (let k = 0; k < 4; k++) { const a = rnd(0, 6.28), rr = Math.sqrt(Math.random()) * this.r * 0.8, x = p.x + this.dx * drift + Math.cos(a) * rr, z = p.z + this.dz * drift + Math.sin(a) * rr;
      c.smoke.emit({ x, y: gy(x, z) + rnd(3, 30), z, vx: this.dx * w * 0.4, vy: rnd(0.3, 2), vz: this.dz * w * 0.4, life: rnd(5, 8), s0: 40, s1: 110, r: 0.45 + rnd(-0.05, 0.08), g: 0.8, b: 0.28, a: 0.26, drag: 0.5, buoy: 0.1 }); }
    c.env.stormTarget = Math.max(c.env.stormTarget, 0.25);
    if (this.t > 300) { this.running = false; this.hazard = null; c.sys.plume = null; c.env.stormTarget = 0; c.log("The cloud has dispersed; decontamination continues", "info"); }
  }
  stop() { this.running = false; this.hazard = null; this.r = 0; if (this.ctx.sys) this.ctx.sys.plume = null; this.ctx.env.stormTarget = 0; }
  status() { return `${Math.round(this.r)} m cloud · ${this.pts.length} sites`; }
}

/** Kinetic rods from orbit: a ring of white-hot impacts, one after another, converging on the target. */
export class OrbitalStrike extends Calamity {
  readonly id = "orbital"; readonly name = "Orbital Strike"; readonly icon = "O"; readonly category = "manmade" as const; hue = 215;
  readonly blurb = "Tungsten rods fall from orbit with no warning. A ring of impacts closes on the target, then one final strike at the centre.";
  needsEpicenter = true;
  params = [{ key: "rods", label: "Rods", min: 4, max: 24, step: 1, value: 10, format: (v: number) => `${v}` }, { key: "r", label: "Ring radius", min: 100, max: 700, step: 20, value: 380, unit: "m", format: (v: number) => `${v} m` }];
  private t = 0; private i = 0; private ex = 0; private ez = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.i = 0; this.elapsed = 0; const e = c.epicenter ?? c.city.downtown; this.ex = e.x; this.ez = e.z;
    c.banner("ORBITAL STRIKE", 3000); c.log("Space surveillance: kinetic projectiles de-orbiting over the city", "alert"); c.audio.start(); c.alertLevel = 3; c.rig.flyTo(new THREE.Vector3(e.x, 40, e.z), 1000, 200, 28, 3);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; const n = this.p("rods"); this.hazard = { x: this.ex, z: this.ez, r: this.p("r") + 240 };
    while (this.i <= n && this.t > 3 + this.i * 0.55) {
      const last = this.i === n, a = (this.i / n) * 6.28 * 1.3, r = last ? 0 : this.p("r") * (1 - this.i / (n + 2)), x = this.ex + Math.cos(a) * r, z = this.ez + Math.sin(a) * r, y = gy(x, z);
      for (let k = 0; k < 14; k++) c.fire.emit({ x, y: y + k * 40, z, vx: 0, vy: -30, vz: 0, life: 0.35, s0: 10, s1: 4, r: 1, g: 0.95, b: 0.9, a: 1, drag: 0, buoy: 0 });
      blast(c, x, z, last ? 95 : 48, last ? 2.2 : 1.1); c.env.flash = Math.max(c.env.flash, last ? 1 : 0.55); this.i++;
    }
    if (this.i > n && this.t > 3 + n * 0.55 + 20) { this.running = false; this.hazard = null; c.log("The bombardment is over", "info"); }
  }
  stop() { this.running = false; this.hazard = null; }
  status() { return `${Math.min(this.i, this.p("rods") + 1)} impacts`; }
}
