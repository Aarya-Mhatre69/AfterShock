import type { Ctx } from "../core";
import { clamp } from "../util";

/** Shared building-collapse animation (pancake or topple), debris and dust. Any calamity can call begin(). */
export class DestructionSystem {
  private active = new Set<number>();
  private t = 0; private logged = 0;
  onCollapse: (id: number, cause: string) => void = () => {};
  constructor(private ctx: Ctx) {}

  begin(i: number, dirX: number, dirZ: number, cause = "structural failure", mode?: "pancake" | "topple") {
    const c = this.ctx, b = c.city.buildings[i], s = c.view.state[i];
    if (s.collapse !== 0) return false;
    s.collapse = 1; s.ct = 0; s.damage = 1; s.dynamic = true; c.view.setAttr(i, "aDamage", 1);
    const slender = mode ? mode === "topple" : b.slender > 3.2 && Math.random() < 0.65;
    s.mode = slender ? "topple" : "pancake"; s.ctDur = slender ? 4.8 : 3.4 + Math.random() * 1.5;
    const l = Math.hypot(dirX, dirZ) || 1; s.dirX = dirX / l; s.dirZ = dirZ / l;
    this.active.add(i); c.stats.collapsed++; c.stats.exposed += Math.round(b.pop * 0.35);
    const n = Math.min(70, 14 + b.floors * 1.4);
    for (let k = 0; k < n; k++) c.debris.spawn(b.x + (Math.random() - 0.5) * b.w, b.y0 + b.h * (0.3 + Math.random() * 0.7), b.z + (Math.random() - 0.5) * b.d, (Math.random() - 0.5) * 14 + s.dirX * 4, 2 + Math.random() * 9, (Math.random() - 0.5) * 14 + s.dirZ * 4, 0.6 + Math.random() * 2.2);
    this.burst(b, 22 + Math.min(40, b.floors), 1);
    c.audio.crash(clamp(1 - Math.hypot(c.camera.position.x - b.x, c.camera.position.z - b.z) / 2500, 0.1, 1) * Math.min(1, 0.4 + b.floors / 30));
    if (this.logged < 8 && b.floors > 9) { this.logged++; c.log(`${b.floors}-storey ${b.kind === 0 ? "glass tower" : "building"} collapses (${cause})`, "alert"); }
    this.onCollapse(i, cause);
    return true;
  }

  private burst(b: { x: number; z: number; w: number; d: number; y0: number }, n: number, strength: number) {
    const c = this.ctx;
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.28, rr = 0.3 + Math.random() * 0.8; c.smoke.emit({ x: b.x + Math.cos(a) * b.w * 0.4 * rr, y: b.y0 + 2 + Math.random() * 6, z: b.z + Math.sin(a) * b.d * 0.4 * rr, vx: Math.cos(a) * (5 + Math.random() * 12) * strength, vy: 3 + Math.random() * 9, vz: Math.sin(a) * (5 + Math.random() * 12) * strength, life: 6 + Math.random() * 6, s0: 14, s1: 60 + Math.random() * 60, r: 0.55, g: 0.5, b: 0.44, a: 0.5, drag: 0.7, buoy: 0.8 }); }
  }

  update(dt: number) {
    this.t += dt; const c = this.ctx;
    for (const i of this.active) {
      const b = c.city.buildings[i], s = c.view.state[i];
      s.ct += dt / s.ctDur; const e = s.ct, fyEnd = Math.max(0.05, 4.5 / Math.max(b.h, 10));
      if (s.mode === "pancake") { s.fy = 1 - e * e * (1 - fyEnd); s.sx = Math.sin(this.t * 17 + i) * b.w * 0.03 * e; s.sz = Math.cos(this.t * 13 + i) * b.d * 0.03 * e; s.shy = -0.1 * e; }
      else s.fy = 1 - Math.max(0, e - 0.75) * 4 * (1 - fyEnd) * 0.9;
      const n = dt * 60 * (0.5 + b.floors / 40);
      for (let k = Math.random() < n % 1 ? 1 : 0, m = Math.floor(n) + k; m > 0; m--) { const a = Math.random() * 6.28; c.smoke.emit({ x: b.x + Math.cos(a) * b.w * 0.5, y: b.y0 + 1 + Math.random() * 5, z: b.z + Math.sin(a) * b.d * 0.5, vx: Math.cos(a) * (3 + Math.random() * 6), vy: 2 + Math.random() * 6, vz: Math.sin(a) * (3 + Math.random() * 6), life: 5 + Math.random() * 5, s0: 12, s1: 50 + Math.random() * 40, r: 0.5, g: 0.46, b: 0.41, a: 0.4, drag: 0.8, buoy: 0.6 }); }
      if (s.ct >= 1) {
        c.view.makeRubble(b); this.active.delete(i); this.burst(b, 14 + Math.min(30, b.floors), 0.7);
        const d = Math.hypot(c.camera.position.x - b.x, c.camera.position.z - b.z); c.rig.shake = Math.max(c.rig.shake, 0.4 * clamp(1 - d / 1800, 0, 1));
        continue;
      }
      c.view.writeMatrices(b);
    }
  }
  reset() { this.active.clear(); this.logged = 0; }
}
