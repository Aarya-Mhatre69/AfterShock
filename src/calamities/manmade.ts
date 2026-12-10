import { Calamity } from "./base";
import { U } from "../render/shared";
import { clamp } from "../util";

/** Grid failure: a cascading blackout rolls out from a substation. */
export class Blackout extends Calamity {
  readonly id = "blackout"; readonly name = "Grid Blackout"; readonly icon = "Z"; readonly category = "manmade" as const;
  readonly blurb = "A substation fails and the outage cascades block by block. Windows, streets and signals go dark.";
  needsEpicenter = true;
  params = [{ key: "spread", label: "Cascade speed", min: 50, max: 600, step: 25, value: 220, unit: "m/s", format: (v: number) => `${v} m/s` }];
  toggles = [{ key: "restore", label: "Restore after 90 s", value: false }];
  private r = 0; private amt = 0; private t = 0; private cx = 0; private cz = 0;
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.r = 0; this.amt = 1;
    const e = c.epicenter ?? c.city.downtown; this.cx = e.x; this.cz = e.z; U.uBlackout.value.set(this.cx, this.cz, 1, 1);
    c.log("Substation fault: protective relays trip across the grid", "alert"); c.banner("CITYWIDE POWER FAILURE", 3000); c.audio.start(); c.audio.thunder(0.5);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    this.r += this.p("spread") * dt; if (this.t > 90 && this.t_("restore")) this.amt = Math.max(0, this.amt - dt * 0.15);
    U.uBlackout.value.set(this.cx, this.cz, this.r, this.amt);
    c.view.lampPower = 1 - this.amt * clamp(this.r / 900, 0, 1);
    if (this.r > 3200 && this.amt >= 1 && !this.logged) { this.logged = true; c.log("Total blackout: no power anywhere in the metropolitan area", "warn"); }
    if (this.amt <= 0) { this.running = false; c.view.lampPower = 1; U.uBlackout.value.w = 0; c.log("Power restored", "info"); }
  }
  private logged = false;
  private t_(k: string) { return this.tog(k); }
  stop() { this.running = false; this.logged = false; U.uBlackout.value.set(0, 0, 0, 0); this.ctx.view.lampPower = 1; }
  status() { return this.running ? `${Math.round(this.r)} m radius dark` : "idle"; }
}

/** Gas-main fire / firestorm: multiple ignitions, wind-driven spread. */
export class Firestorm extends Calamity {
  readonly id = "firestorm"; readonly name = "Firestorm"; readonly icon = "F"; readonly category = "manmade" as const;
  readonly blurb = "Simultaneous ignitions from ruptured gas mains. Wind drives the fire front through dense blocks.";
  needsEpicenter = true;
  params = [
    { key: "n", label: "Ignition points", min: 1, max: 40, step: 1, value: 10, format: (v: number) => `${v}` },
    { key: "wind", label: "Wind", min: 0, max: 20, step: 1, value: 8, unit: "m/s", format: (v: number) => `${v} m/s` },
    { key: "spread", label: "Spread rate", min: 0.05, max: 0.5, step: 0.01, value: 0.16, format: (v: number) => `${Math.round(v * 100)}%` },
  ];
  start() {
    const c = this.ctx; this.running = true; this.elapsed = 0;
    const e = c.epicenter ?? c.city.downtown, wind = this.p("wind"), a = Math.random() * 6.28;
    c.fires.windX = Math.cos(a) * wind * 0.6; c.fires.windZ = Math.sin(a) * wind * 0.6; c.fires.spreadChance = this.p("spread"); U.uWind.value = wind / 20;
    const cand = c.fires.near(e.x, e.z, 420); let ig = 0;
    for (let k = 0; k < this.p("n") * 3 && ig < this.p("n"); k++) if (cand.length && c.fires.ignite(cand[Math.floor(Math.random() * cand.length)])) ig++;
    c.log(`${ig} fires ignited by gas-main ruptures, wind ${wind} m/s`, "alert"); c.banner("MULTIPLE STRUCTURE FIRES", 3000); c.alertLevel = Math.max(c.alertLevel, 2); c.audio.start();
  }
  update(dt: number) { void dt; this.elapsed += dt; if (this.running && this.ctx.fires.fires.size === 0 && this.elapsed > 5) { this.running = false; this.ctx.log("Fires burned out", "info"); } }
  stop() { this.running = false; U.uWind.value = 0; }
  reset() { this.stop(); this.ctx.fires.reset(); }
  status() { return `${this.ctx.fires.fires.size} burning · ${this.ctx.fires.burnt.size} burnt out`; }
}

/** Industrial explosion: blast wave, shattered glass, structural collapse, fireball and secondary fires. */
export class Explosion extends Calamity {
  readonly id = "explosion"; readonly name = "Industrial Blast"; readonly icon = "!"; readonly category = "manmade" as const;
  readonly blurb = "A chemical depot detonates. Overpressure shatters glass for blocks and flattens everything near ground zero.";
  needsEpicenter = true;
  params = [{ key: "yield", label: "Blast yield", min: 5, max: 1200, step: 5, value: 320, unit: "t TNT", format: (v: number) => `${v} t TNT` }];
  private t = 0; private ex = 0; private ez = 0; private R = 100; private front = 0; private done: Set<number> = new Set(); private fireball: { x: number; y: number; z: number } | null = null;
  start() {
    const c = this.ctx; this.running = true; this.t = 0; this.done.clear();
    const e = c.epicenter ?? { x: -700, z: 330 }; this.ex = e.x; this.ez = e.z; this.R = 34 * Math.cbrt(this.p("yield")); this.front = 0;
    const gy = c.city.buildings.length ? 0 : 0; void gy;
    c.log(`Detonation of ~${this.p("yield")} t TNT equivalent: severe damage radius ${Math.round(this.R)} m`, "alert"); c.banner("EXPLOSION", 2500); c.audio.start(); c.audio.thunder(1); c.rig.shake = 6; c.alertLevel = 3;
    c.env.flash = 1; this.fireball = { x: this.ex, y: 12, z: this.ez };
    for (let k = 0; k < 160; k++) { const a = Math.random() * 6.28, r = Math.random(); c.fire.emit({ x: this.ex + Math.cos(a) * r * this.R * 0.15, y: 8 + Math.random() * this.R * 0.25, z: this.ez + Math.sin(a) * r * this.R * 0.15, vx: Math.cos(a) * 20 * r, vy: 10 + Math.random() * 40, vz: Math.sin(a) * 20 * r, life: 1.2 + Math.random() * 1.6, s0: 40 + Math.random() * 40, s1: 140 + this.R * 0.5, r: 1, g: 0.55 + Math.random() * 0.3, b: 0.15, a: 1, drag: 0.8, buoy: 14 }); }
    for (let k = 0; k < 220; k++) { const a = Math.random() * 6.28, r = Math.random(); c.smoke.emit({ x: this.ex + Math.cos(a) * r * 25, y: 10 + Math.random() * 30, z: this.ez + Math.sin(a) * r * 25, vx: Math.cos(a) * 6 * r, vy: 20 + Math.random() * 45, vz: Math.sin(a) * 6 * r, life: 12 + Math.random() * 14, s0: 40, s1: 160 + this.R * 0.7, r: 0.1, g: 0.09, b: 0.09, a: 0.75, drag: 0.35, buoy: 1.2 }); }
    for (let k = 0; k < 90; k++) c.debris.spawn(this.ex + (Math.random() - 0.5) * 20, 6, this.ez + (Math.random() - 0.5) * 20, (Math.random() - 0.5) * 120, 20 + Math.random() * 60, (Math.random() - 0.5) * 120, 0.8 + Math.random() * 2.5);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t; this.front += 340 * dt;
    U.uQuake.value.set(this.ex, this.ez, this.front, clamp(1 - this.t / 4, 0, 1) * 0.8);
    c.rig.shake = Math.max(0, c.rig.shake * Math.exp(-dt * 2));
    for (const b of c.city.buildings) {
      if (this.done.has(b.id)) continue; const r = Math.hypot(b.x - this.ex, b.z - this.ez);
      if (r > this.front) continue; this.done.add(b.id);
      const s = c.view.state[b.id]; if (s.collapse !== 0) continue;
      const p = Math.pow(this.R / Math.max(r, this.R * 0.2), 1.7) * (1 / b.capacity) * (b.kind === 0 ? 1.15 : 1) * (1 + 1.2 / Math.max(1, b.floors / 6));
      s.damage = Math.min(1.1, s.damage + p * 0.8); c.view.setAttr(b.id, "aDamage", Math.min(1, s.damage));
      if (s.damage >= 1) c.destruction.begin(b.id, b.x - this.ex, b.z - this.ez, "blast overpressure", "pancake");
      else if (p > 0.35 && Math.random() < 0.55) c.fires.ignite(b.id);
      if (r < this.R * 0.25 && s.collapse === 0) { c.destruction.begin(b.id, b.x - this.ex, b.z - this.ez, "blast overpressure", "pancake"); }
    }
    if (this.front > 1800) { this.running = false; U.uQuake.value.w = 0; c.log("Blast wave dissipated. Fires and structural damage persist.", "info"); }
  }
  stop() { this.running = false; U.uQuake.value.set(0, 0, 0, 0); }
  status() { return this.running ? `blast front ${Math.round(this.front)} m` : "idle"; }
}
