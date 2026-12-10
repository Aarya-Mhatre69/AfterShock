import * as THREE from "three";
import type { Ctx } from "../core";

interface Fire { b: number; age: number; burn: number; level: number; acc: number; accS: number; spreadT: number }

/** Building fires: ignition, growth, spread to neighbours, burnout. Shared by earthquakes, gas leaks, explosions... */
export class FireSystem {
  readonly fires = new Map<number, Fire>();
  readonly lights: THREE.PointLight[] = [];
  private lightT = 0;
  private grid = new Map<string, number[]>();
  windX = 0; windZ = 0; spreadChance = 0.1;
  /** firebreaks: returns true where fire must not take hold */ shield: ((x: number, z: number) => boolean) | null = null;
  readonly burnt = new Set<number>();

  constructor(private ctx: Ctx) {
    for (let i = 0; i < 4; i++) { const l = new THREE.PointLight(0xff7a30, 0, 140, 2); l.castShadow = false; ctx.scene.add(l); this.lights.push(l); }
    for (const b of ctx.city.buildings) { const k = `${Math.floor(b.x / 60)},${Math.floor(b.z / 60)}`; (this.grid.get(k) ?? this.grid.set(k, []).get(k)!).push(b.id); }
  }

  near(x: number, z: number, r: number): number[] {
    const out: number[] = [], c = Math.ceil(r / 60);
    for (let i = -c; i <= c; i++) for (let j = -c; j <= c; j++) { const a = this.grid.get(`${Math.floor(x / 60) + i},${Math.floor(z / 60) + j}`); if (a) for (const id of a) { const b = this.ctx.city.buildings[id]; if (Math.hypot(b.x - x, b.z - z) <= r) out.push(id); } }
    return out;
  }

  ignite(id: number) {
    if (this.fires.has(id) || this.burnt.has(id)) return false;
    { const b = this.ctx.city.buildings[id]; if (this.shield && this.shield(b.x, b.z)) return false; }
    this.fires.set(id, { b: id, age: 0, burn: 40 + Math.random() * 60, level: 0.15, acc: 0, accS: 0, spreadT: 1 + Math.random() * 2 });
    this.ctx.stats.burning = this.fires.size; return true;
  }

  /** put out a fire (rescue crews). Returns true if something was burning. */
  extinguish(id: number) {
    if (!this.fires.delete(id)) return false;
    this.ctx.view.setAttr(id, "aFire", 0); this.ctx.view.state[id].fire = 0; this.ctx.stats.burning = this.fires.size; this.ctx.stats.saved++; return true;
  }

  update(dt: number) {
    const { view, city, fire, smoke, flood } = this.ctx;
    for (const [id, f] of this.fires) {
      const b = city.buildings[id], s = view.state[id];
      f.age += dt;
      // flooded buildings are extinguished
      if (flood.depthAt(b.x, b.z) > 1.6) { this.fires.delete(id); view.setAttr(id, "aFire", 0); continue; }
      f.level = Math.min(1, f.level + dt / 14);
      if (f.age > f.burn) { this.fires.delete(id); this.burnt.add(id); s.fire = 2; view.setAttr(id, "aFire", 2); this.ctx.stats.burning = this.fires.size; continue; }
      s.fire = f.level; view.setAttr(id, "aFire", Math.max(0.05, f.level * (0.85 + 0.15 * Math.sin(f.age * 7))));
      const area = Math.min(2.6, (b.w * b.d) / 500), roofY = b.y0 + b.h * s.fy;
      f.acc += dt * 26 * f.level * area; f.accS += dt * 7 * f.level * Math.sqrt(area);
      while (f.acc >= 1) {
        f.acc--; const x = b.x + (Math.random() - 0.5) * b.w * 0.8, z = b.z + (Math.random() - 0.5) * b.d * 0.8;
        fire.emit({ x, y: roofY + Math.random() * 2, z, vx: this.windX * 0.5, vy: 6 + Math.random() * 7, vz: this.windZ * 0.5, life: 0.8 + Math.random() * 0.9, s0: 8 + Math.random() * 6, s1: 2, r: 1, g: 0.42 + Math.random() * 0.3, b: 0.08, a: 0.9, drag: 0.4, buoy: 5 });
      }
      while (f.accS >= 1) {
        f.accS--; const x = b.x + (Math.random() - 0.5) * b.w * 0.6, z = b.z + (Math.random() - 0.5) * b.d * 0.6, g = 0.05 + Math.random() * 0.07;
        smoke.emit({ x, y: roofY + 4, z, vx: this.windX + (Math.random() - 0.5) * 2, vy: 5 + Math.random() * 4, vz: this.windZ + (Math.random() - 0.5) * 2, life: 9 + Math.random() * 7, s0: 10, s1: 70 + Math.random() * 60, r: g, g, b: g, a: 0.55, drag: 0.18, buoy: 1.6 });
      }
      f.spreadT -= dt;
      if (f.spreadT <= 0) {
        f.spreadT = 1.5 + Math.random();
        for (const n of this.near(b.x, b.z, 52)) if (n !== id && Math.random() < this.spreadChance * f.level) {
          const nb = city.buildings[n]; if (flood.depthAt(nb.x, nb.z) < 0.3 && this.ignite(n)) this.ctx.log(`Fire spreads to a ${nb.floors}-storey block`, "warn");
        }
      }
    }
    this.lightT -= dt;
    if (this.lightT <= 0) {
      this.lightT = 0.35;
      const cam = this.ctx.camera.position, arr: { d: number; f: Fire }[] = [];
      for (const f of this.fires.values()) { const b = city.buildings[f.b]; arr.push({ d: Math.hypot(b.x - cam.x, b.z - cam.z), f }); }
      arr.sort((a, b) => a.d - b.d);
      this.lights.forEach((l, i) => { const a = arr[i]; if (!a) { l.userData.on = false; return; } const b = city.buildings[a.f.b]; l.position.set(b.x, b.y0 + b.h * view.state[b.id].fy + 6, b.z); l.userData.on = true; l.userData.level = a.f.level; });
    }
    for (const l of this.lights) { const on = l.userData.on ? (l.userData.level ?? 0) : 0; l.intensity += (on * (6000 + 2500 * Math.sin(performance.now() * 0.013 + l.id)) - l.intensity) * Math.min(1, dt * 6); }
  }

  reset() {
    for (const id of this.fires.keys()) this.ctx.view.setAttr(id, "aFire", 0);
    for (const id of this.burnt) this.ctx.view.setAttr(id, "aFire", 0);
    this.fires.clear(); this.burnt.clear(); this.ctx.stats.burning = 0; for (const l of this.lights) { l.intensity = 0; l.userData.on = false; }
  }
}
