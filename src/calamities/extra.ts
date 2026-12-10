import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { groundY } from "../world/terrain";
import { clamp } from "../util";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gy = (x: number, z: number) => Math.max(0, groundY(clamp(x, -2600, 2600), clamp(z, -2600, 2600)));
const V = (x: number, z: number, dy = 0) => new THREE.Vector3(x, gy(x, z) + dy, z);

/** Wind-driven fire front through the forests and hill suburbs. */
export class Wildfire extends Calamity {
  readonly id = "wildfire"; readonly name = "Wildfire"; readonly icon = "W"; readonly category = "natural" as const; hue = 24;
  readonly blurb = "Dry vegetation ignites and a wind-driven front races through the hill forests and into the suburbs.";
  needsEpicenter = true;
  params = [
    { key: "wind", label: "Wind", min: 0, max: 20, step: 1, value: 12, unit: "m/s", format: (v: number) => `${v} m/s` },
    { key: "speed", label: "Spread", min: 0.4, max: 2, step: 0.1, value: 1, format: (v: number) => `${v.toFixed(1)}x` },
  ];
  private t = 0; private R = 20; private ox = 0; private oz = 0; private dx = 1; private dz = 0; private ring: number[] = []; private scan = 0; private cx = 0; private cz = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.elapsed = 0; this.R = 25;
    const e = c.epicenter ?? { x: 100, z: -700 }; this.ox = e.x; this.oz = e.z; const a = Math.random() * 6.28; this.dx = Math.cos(a); this.dz = Math.sin(a);
    const w = this.p("wind"); c.fires.windX = this.dx * w * 0.6; c.fires.windZ = this.dz * w * 0.6; c.fires.spreadChance = 0.18; U.uWind.value = w / 20;
    c.banner("WILDFIRE", 3000); c.log("Wildfire ignites in dry brush and spreads with the wind", "alert"); c.alertLevel = Math.max(c.alertLevel, 2); c.audio.start(); c.env.stormTarget = 0.25;
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    const w = this.p("wind"), sp = this.p("speed"); this.R += dt * (4 + w * 0.7) * sp * (this.R < 700 ? 1 : 0.4);
    // the fire's centre drifts downwind so the front is fastest in that direction
    this.cx = this.ox + this.dx * this.R * 0.45; this.cz = this.oz + this.dz * this.R * 0.45; const Rr = this.R * 0.9;
    this.hazard = { x: this.cx, z: this.cz, r: Rr + 350 };
    this.scan -= dt;
    if (this.scan <= 0) {
      this.scan = 0.5; this.ring.length = 0; const trees = c.city.trees, shield = c.fires.shield;
      for (let i = 0; i < trees.length; i++) { const t = trees[i], d = Math.hypot(t.x - this.cx, t.z - this.cz); if (d < Rr && d > Rr - 70 - this.R * 0.1 && !(shield && shield(t.x, t.z))) this.ring.push(i); }
      // buildings at the edge of the front catch fire
      for (const id of c.fires.near(this.cx, this.cz, Rr + 30)) { const b = c.city.buildings[id]; const d = Math.hypot(b.x - this.cx, b.z - this.cz); if (d > Rr - 40 && Math.random() < 0.06) c.fires.ignite(id); }
    }
    const n = Math.min(this.ring.length, Math.floor(60 + this.R * 0.12));
    for (let k = 0; k < n * dt * 3; k++) {
      const t = c.city.trees[this.ring[Math.floor(Math.random() * this.ring.length)]]; if (!t) break;
      c.fire.emit({ x: t.x + rnd(-3, 3), y: t.y + rnd(1, 8), z: t.z + rnd(-3, 3), vx: this.dx * w * 0.3, vy: rnd(4, 12), vz: this.dz * w * 0.3, life: rnd(0.8, 1.6), s0: rnd(8, 16), s1: 2, r: 1, g: rnd(0.35, 0.65), b: 0.08, a: 0.9, drag: 0.4, buoy: 4 });
      if (Math.random() < 0.35) c.smoke.emit({ x: t.x, y: t.y + 8, z: t.z, vx: this.dx * (4 + w * 0.5), vy: rnd(6, 12), vz: this.dz * (4 + w * 0.5), life: rnd(8, 14), s0: 14, s1: 90, r: 0.2, g: 0.19, b: 0.18, a: 0.5, drag: 0.2, buoy: 1.6 });
    }
    c.env.stormTarget = clamp(0.1 + this.R / 1800, 0, 0.55); c.audio.rumble(0.12);
    if (this.t > 120 && c.fires.fires.size === 0) { this.running = false; this.hazard = null; c.env.stormTarget = 0; c.log("The wildfire burns out", "info"); }
    if (this.t > 260) { this.running = false; this.hazard = null; c.env.stormTarget = 0; }
  }
  stop() { this.running = false; this.hazard = null; U.uWind.value = 0; this.ring.length = 0; this.ctx.env.stormTarget = 0; }
  reset() { this.stop(); }
  status() { return `${Math.round(this.R)} m front`; }
}

/** A slope fails: a river of rock, mud and dust runs downhill, taking buildings with it. */
export class Landslide extends Calamity {
  readonly id = "landslide"; readonly name = "Landslide"; readonly icon = "L"; readonly category = "natural" as const; hue = 32;
  readonly blurb = "A saturated slope lets go. Place it on the hills: the slide follows the steepest descent.";
  needsEpicenter = true;
  params = [{ key: "vol", label: "Slide width", min: 60, max: 260, step: 10, value: 130, unit: "m", format: (v: number) => `${v} m` }];
  private x = 0; private z = 0; private vx = 0; private vz = 0; private t = 0; private dist = 0; private hit = new Set<number>();
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.dist = 0; this.hit.clear();
    const e = c.epicenter ?? { x: 100, z: -600 }; this.x = e.x; this.z = e.z; this.vx = this.vz = 0;
    c.banner("LANDSLIDE", 2800); c.log("The slope fails and a debris flow runs downhill", "alert"); c.audio.start(); c.audio.thunder(0.7); c.rig.shake = 3; c.alertLevel = Math.max(c.alertLevel, 2);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; const W = this.p("vol");
    // follow the steepest descent with some inertia
    const e = 12, gx = (gy(this.x + e, this.z) - gy(this.x - e, this.z)) / (2 * e), gz = (gy(this.x, this.z + e) - gy(this.x, this.z - e)) / (2 * e), s = Math.hypot(gx, gz);
    const acc = 14 * s; this.vx += (-gx * 60 - this.vx * 0.04) * dt * (s > 0.03 ? 1 : 0.2); this.vz += (-gz * 60 - this.vz * 0.04) * dt * (s > 0.03 ? 1 : 0.2);
    const sp = Math.hypot(this.vx, this.vz), cap = 34; if (sp > cap) { this.vx *= cap / sp; this.vz *= cap / sp; } else if (s <= 0.03) { this.vx *= Math.exp(-dt * 0.8); this.vz *= Math.exp(-dt * 0.8); }
    void acc; this.x += this.vx * dt; this.z += this.vz * dt; this.dist += Math.hypot(this.vx, this.vz) * dt; const y = gy(this.x, this.z);
    this.hazard = { x: this.x, z: this.z, r: 380 };
    const w = W * (0.7 + Math.min(1, this.dist / 400) * 0.6);
    for (let k = 0; k < 14; k++) c.smoke.emit({ x: this.x + rnd(-w, w) * 0.5, y: y + rnd(1, 10), z: this.z + rnd(-w, w) * 0.5, vx: this.vx * 0.5 + rnd(-6, 6), vy: rnd(3, 12), vz: this.vz * 0.5 + rnd(-6, 6), life: rnd(5, 9), s0: 20, s1: 90, r: 0.45, g: 0.36, b: 0.27, a: 0.55, drag: 0.4, buoy: 0.6 });
    for (let k = 0; k < 3; k++) c.debris.spawn(this.x + rnd(-w, w) * 0.4, y + 2, this.z + rnd(-w, w) * 0.4, this.vx * 0.6 + rnd(-8, 8), rnd(2, 12), this.vz * 0.6 + rnd(-8, 8), rnd(0.8, 3));
    c.rig.shake = Math.max(c.rig.shake, clamp(2.4 * Math.exp(-this.t * 0.12), 0, 3)); c.audio.rumble(0.55 * Math.exp(-this.t * 0.05));
    for (const id of c.fires.near(this.x, this.z, w * 0.7)) { if (this.hit.has(id)) continue; const b = c.city.buildings[id]; if (Math.hypot(b.x - this.x, b.z - this.z) < w * 0.5 + b.w * 0.4) { this.hit.add(id); c.destruction.begin(id, this.vx, this.vz, "landslide", "topple"); } }
    if (Math.hypot(this.vx, this.vz) < 1.2 && this.t > 6 || this.t > 50) { this.running = false; this.hazard = null; c.audio.rumble(0); c.log(`The slide stops after ${Math.round(this.dist)} m`, "info"); }
  }
  stop() { this.running = false; this.hazard = null; this.ctx.audio.rumble(0); }
  status() { return `${Math.round(this.dist)} m travelled`; }
}

/** A toxic gas cloud drifts downwind over the districts. People inside it are casualties. */
export class ChemicalPlume extends Calamity {
  readonly id = "chemical"; readonly name = "Chemical Leak"; readonly icon = "C"; readonly category = "manmade" as const; hue = 78;
  readonly blurb = "A tank farm ruptures and a toxic cloud drifts downwind. Evacuate the crossing streets.";
  needsEpicenter = true;
  params = [{ key: "wind", label: "Wind", min: 1, max: 14, step: 1, value: 6, unit: "m/s", format: (v: number) => `${v} m/s` }];
  private t = 0; private ox = 0; private oz = 0; private dx = 1; private dz = 0; r = 0; px = 0; pz = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; const e = c.epicenter ?? { x: -700, z: 330 }; this.ox = e.x; this.oz = e.z;
    const a = Math.random() * 6.28; this.dx = Math.cos(a); this.dz = Math.sin(a); c.fires.windX = this.dx * this.p("wind") * 0.4; c.fires.windZ = this.dz * this.p("wind") * 0.4;
    c.banner("TOXIC GAS RELEASE", 3000); c.log("Chemical tank ruptures: toxic plume spreading downwind", "alert"); c.audio.start(); c.audio.crash(0.8); c.alertLevel = Math.max(c.alertLevel, 2); c.rig.shake = 2;
    for (let k = 0; k < 40; k++) c.fire.emit({ x: this.ox + rnd(-10, 10), y: gy(this.ox, this.oz) + rnd(2, 14), z: this.oz + rnd(-10, 10), vx: rnd(-12, 12), vy: rnd(6, 24), vz: rnd(-12, 12), life: rnd(0.8, 1.5), s0: 18, s1: 4, r: 1, g: 0.6, b: 0.2, a: 0.95, drag: 0.5, buoy: 3 });
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; const w = this.p("wind");
    this.r = Math.min(520, 14 + this.t * 9) * (this.t > 150 ? Math.max(0, 1 - (this.t - 150) / 40) : 1); const drift = Math.min(this.t, 150) * w * 0.9;
    this.px = this.ox + this.dx * drift; this.pz = this.oz + this.dz * drift; this.hazard = { x: this.px, z: this.pz, r: this.r + 220 };
    c.sys.plume = { x: this.px, z: this.pz, r: this.r };
    for (let k = 0; k < 7; k++) { const a = Math.random() * 6.28, rr = Math.sqrt(Math.random()) * this.r; c.smoke.emit({ x: this.px + Math.cos(a) * rr, y: gy(this.px, this.pz) + rnd(4, 38), z: this.pz + Math.sin(a) * rr, vx: this.dx * w * 0.6, vy: rnd(0.5, 3), vz: this.dz * w * 0.6, life: rnd(4, 7), s0: 40, s1: 100, r: 0.62 + rnd(-0.05, 0.1), g: 0.72, b: 0.16, a: 0.28, drag: 0.5, buoy: 0.1 }); }
    c.env.stormTarget = 0.3;
    if (this.t > 190) { this.running = false; this.hazard = null; c.sys.plume = null; c.env.stormTarget = 0; c.log("The plume disperses", "info"); }
  }
  stop() { this.running = false; this.hazard = null; this.ctx.sys.plume = null; this.r = 0; this.ctx.env.stormTarget = 0; }
  status() { return `${Math.round(this.r)} m cloud`; }
}

/** Mount Kestrel erupts to the north: ash column, bombs, pyroclastic surge. */
export class VolcanoEruption extends Calamity {
  readonly id = "volcano"; readonly name = "Eruption"; readonly icon = "V"; readonly category = "natural" as const; hue = 12;
  readonly blurb = "The volcano north of the city erupts: lava bombs rain on the hills, an ash column fills the sky.";
  needsEpicenter = false;
  params = [{ key: "power", label: "Eruption power", min: 0.5, max: 2.2, step: 0.1, value: 1.1, format: (v: number) => `${v.toFixed(1)}x` }];
  start() {
    const c = this.ctx, v = c.sys.structures.volcano; this.stop(); this.running = true; this.elapsed = 0; v.erupt(this.p("power"));
    c.banner("MOUNT KESTREL ERUPTS", 3600); c.log("Volcanic eruption: ash column, bombs and pyroclastic flows", "alert"); c.audio.start(); c.audio.thunder(1); c.alertLevel = 3; c.env.flash = 1;
    c.rig.flyTo(V(v.x, v.z + 200, 120), 2700, 12, 12, 4.2);
  }
  update(dt: number) {
    if (!this.running) return; const v = this.ctx.sys.structures.volcano; this.elapsed += dt; this.hazard = { x: v.x, z: v.z + 900, r: 1600 };
    if (!v.erupting) { this.running = false; this.hazard = null; this.ctx.log("The eruption subsides", "info"); }
  }
  stop() { this.running = false; this.hazard = null; this.ctx.sys.structures?.volcano.stop(); this.ctx.env.stormTarget = 0; }
  status() { return this.running ? `${Math.round(this.ctx.sys.structures.volcano.front.r)} m flow front` : "idle"; }
}

/** The suspension bridge fails: resonance builds until the deck tears apart. */
export class BridgeFailure extends Calamity {
  readonly id = "bridge"; readonly name = "Bridge Collapse"; readonly icon = "B"; readonly category = "manmade" as const; hue = 16;
  readonly blurb = "The river suspension bridge starts to sway wildly and the deck tears away.";
  options = [{ key: "cause", label: "Cause", value: "resonance", options: [{ value: "resonance", label: "Wind resonance" }, { value: "fault", label: "Cable fault" }] }];
  needsEpicenter = false;
  start() {
    const c = this.ctx, b = c.sys.structures.bridge; this.stop(); this.running = true; this.elapsed = 0; b.fail(this.o("cause") === "resonance");
    c.audio.start(); c.alertLevel = Math.max(c.alertLevel, 2);
    c.banner(this.o("cause") === "resonance" ? "BRIDGE OSCILLATING" : "CABLE FAULT", 3000); c.log("The suspension bridge begins to fail", "alert");
    c.rig.flyTo(V(b.cx, b.z, 12), 230, 200, 16, 3.4);
  }
  update(dt: number) {
    if (!this.running) return; const b = this.ctx.sys.structures.bridge; this.elapsed += dt; this.hazard = { x: b.cx, z: b.z, r: 160 };
    if (b.snapped && this.elapsed > 12) { this.running = false; this.hazard = null; }
  }
  stop() { this.running = false; this.hazard = null; }
  reset() { this.stop(); this.ctx.sys.structures?.bridge.reset(); }
  status() { const b = this.ctx.sys.structures.bridge; return b.snapped ? "deck collapsed" : `stress ${Math.round(b.stress * 100)}%`; }
}

/** Hackers seize the grid: the blackout cascades out from a substation, the power station trips, traffic locks up. */
export class Cyberattack extends Calamity {
  readonly id = "cyber"; readonly name = "Cyberattack"; readonly icon = "Z"; readonly category = "manmade" as const; hue = 190;
  readonly blurb = "Control systems are compromised. The blackout cascades block by block and traffic signals fail.";
  needsEpicenter = true;
  params = [{ key: "spread", label: "Cascade speed", min: 60, max: 600, step: 20, value: 240, unit: "m/s", format: (v: number) => `${v} m/s` }];
  toggles = [{ key: "restore", label: "Restore after 100 s", value: true }];
  private t = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; const e = c.epicenter ?? c.city.downtown;
    c.sys.grid.trigger(e.x, e.z, 3300, this.p("spread"), "cyberattack", this.tog("restore") ? 100 : 1e9); c.traffic.freeze(true);
    c.banner("CYBERATTACK", 3000); c.log("Substation controllers compromised: cascading failure", "alert"); c.audio.start(); c.audio.thunder(0.5); c.alertLevel = Math.max(c.alertLevel, 1.5);
  }
  update(dt: number) {
    if (!this.running) return; this.t += dt; this.elapsed = this.t; const c = this.ctx;
    c.rig.shake = Math.max(0, c.rig.shake * Math.exp(-dt * 3));
    if (this.t > 20 && this.t < 22) c.traffic.freeze(true);
    if (this.t > 105 || (!this.tog("restore") && this.t > 60)) { this.running = false; c.traffic.freeze(false); if (this.tog("restore")) c.log("Power and traffic signals restored", "info"); }
  }
  stop() { this.running = false; this.ctx.traffic.freeze(false); }
  reset() { this.stop(); this.ctx.sys.grid?.reset(); }
  status() { return `${this.ctx.sys.grid.outageKm2.toFixed(1)} km² dark`; }
}
