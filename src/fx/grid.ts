import type { Ctx } from "../core";
import { U } from "../render/shared";
import { clamp } from "../util";

export interface Zone { x: number; z: number; r: number; target: number; speed: number; amt: number; heal: number }

/** Power grid: outage zones spread outward from a fault. Drives the window/streetlight blackout shader. */
export class Grid {
  zones: Zone[] = []; private lastKm = 0; reasons: string[] = [];
  constructor(private ctx: Ctx) {}
  trigger(x: number, z: number, target: number, speed: number, why: string, heal = 1e9) {
    const near = this.zones.find((q) => Math.hypot(q.x - x, q.z - z) < 250);
    if (near) { near.target = Math.max(near.target, target); near.heal = Math.min(near.heal, heal); return; }
    this.zones.push({ x, z, r: 0, target, speed, amt: 1, heal }); if (!this.reasons.includes(why)) this.reasons.push(why);
    this.ctx.log(`Power outage: ${why}`, "warn");
  }
  /** water-main pressure (1 = normal); pumping stations fail with the grid */
  pressureAt(x: number, z: number) { let p = 1; for (const q of this.zones) if (Math.hypot(q.x - x, q.z - z) < q.r) p = Math.min(p, 1 - 0.65 * q.amt); return p; }
  /** a crew on site brings the zone back online faster */
  repair(q: Zone, dt: number) { q.amt = Math.max(0, q.amt - dt * 0.035); q.target = q.r; }
  has(q: Zone) { return this.zones.includes(q); }
  get outageKm2() { let km = 0; for (const q of this.zones) km += (Math.PI * q.r * q.r * q.amt) / 1e6; return Math.min(km, 5.8); }
  update(dt: number) {
    let best: Zone | null = null;
    for (const q of this.zones) { q.r = Math.min(q.target, q.r + q.speed * dt); q.heal -= dt; if (q.heal < 0) q.amt = Math.max(0, q.amt - dt * 0.12); if (!best || q.r * q.amt > best.r * best.amt) best = q; }
    this.zones = this.zones.filter((q) => q.amt > 0.001);
    const c = this.ctx;
    if (best) { U.uBlackout.value.set(best.x, best.z, best.r, best.amt); c.view.lampPower = 1 - best.amt * clamp(best.r / 900, 0, 1); }
    else if (this.lastKm > 0) { U.uBlackout.value.set(0, 0, 0, 0); c.view.lampPower = 1; }
    this.lastKm = best ? 1 : 0;
  }
  reset() { this.zones = []; this.reasons = []; U.uBlackout.value.set(0, 0, 0, 0); this.ctx.view.lampPower = 1; this.lastKm = 0; }
}
