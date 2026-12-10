import * as THREE from "three";
import type { Ctx } from "../core";
import { U } from "../render/shared";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "../render/landmarks";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Knock-on effects that make a disaster feel like a system rather than a single event:
 * gas-main explosions in burning districts, aftershocks, outages from heavy damage, and metro stations that flood.
 */
export class Secondary {
  private gasT = 6; private gasN = 0; private afterT: number[] = []; private eqWas = false; private lastCollapsed = 0; private outageStep = 0; aftershocks = 0; gasBlasts = 0;
  readonly stations: { x: number; z: number; flooded: boolean; mat: THREE.MeshBasicMaterial }[] = [];
  private group = new THREE.Group();

  constructor(private ctx: Ctx) {
    // metro station entrances on downtown corners
    const c = ctx.city, dc = c.downtown, picks: [number, number][] = [];
    const xs = c.xs.filter((l) => Math.abs(l.pos - dc.x) < 330), zs = c.zs.filter((l) => Math.abs(l.pos - dc.z) < 330);
    for (let i = 0; i < xs.length; i += 2) for (let j = (i / 2) % 2; j < zs.length; j += 3) picks.push([xs[i].pos + xs[i].hw + 5, zs[j].pos + zs[j].hw + 5]);
    picks.filter(([x, z]) => groundY(x, z) > 1.5).sort(() => Math.random() - 0.5).slice(0, 9).forEach(([x, z]) => {
      const mat = new THREE.MeshBasicMaterial({ color: 0x2f9bff }), g = new THREE.Group(); g.position.set(x, groundY(x, z), z);
      g.add(new THREE.Mesh(merge([paint(box(5, 0.5, 4, 0, 0, 0), "#aab4bc"), paint(box(5, 3.2, 0.3, 0, 0.5, -1.8), "#5f6c77"), paint(box(0.3, 3.2, 3.6, -2.4, 0.5, 0), "#5f6c77"), paint(box(0.3, 3.2, 3.6, 2.4, 0.5, 0), "#5f6c77"), paint(box(5.2, 0.4, 4.2, 0, 3.6, 0), "#8793a0"), paint(box(0.3, 4, 0.3, 2.2, 0, 2.2), "#2c353d")]), vcMat()));
      const sign = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 0.4), mat); sign.position.set(2.2, 5.6, 2.2); g.add(sign); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      this.group.add(g); this.stations.push({ x, z, flooded: false, mat });
    });
    ctx.scene.add(this.group);
  }
  get floodedStations() { return this.stations.filter((s) => s.flooded).length; }

  update(dt: number) {
    const c = this.ctx, s = c.stats, eq = c.calamities.get("earthquake");
    // --- aftershocks
    if (this.eqWas && !eq?.running && s.magnitude >= 6.3) { const n = 2 + Math.floor(Math.random() * 3); this.afterT = Array.from({ length: n }, (_, i) => 6 + i * rnd(9, 16)); }
    this.eqWas = !!eq?.running;
    for (let i = this.afterT.length - 1; i >= 0; i--) { this.afterT[i] -= dt; if (this.afterT[i] <= 0) { this.afterT.splice(i, 1); this.aftershock(); } }
    // --- gas explosions in big fires
    this.gasT -= dt;
    if (this.gasT <= 0) {
      this.gasT = rnd(5, 9);
      if (s.burning >= 6 && this.gasN < 8) { const ids = [...c.fires.fires.entries()].filter(([, f]) => f.age > 14 && f.level > 0.7).map(([id]) => id); if (ids.length && Math.random() < 0.7) { this.gas(ids[Math.floor(Math.random() * ids.length)]); } }
    }
    // --- outages from heavy damage
    if (s.collapsed >= 40 + this.outageStep * 120 && c.epicenter) { this.outageStep++; c.sys.grid?.trigger(c.epicenter.x, c.epicenter.z, Math.min(2600, 500 + s.collapsed * 2.4), 190, "damaged substations"); }
    this.lastCollapsed = s.collapsed;
    // --- metro stations
    const t = U.uTime.value;
    for (const st of this.stations) {
      const d = c.flood.active ? c.flood.depthAt(st.x, st.z) : 0;
      if (!st.flooded && d > 0.3) { st.flooded = true; c.log("Metro station flooding", "warn"); }
      if (st.flooded) {
        st.mat.color.setRGB(1, 0.2, 0.15).multiplyScalar(Math.sin(t * 5) > 0 ? 1 : 0.2);
        if (Math.random() < dt * 6 * Math.min(1, d + 0.4)) c.smoke.emit({ x: st.x + rnd(-1.5, 1.5), y: groundY(st.x, st.z) + 1, z: st.z + rnd(-1.5, 1.5), vx: rnd(-2, 2), vy: rnd(8, 16), vz: rnd(-2, 2), life: 1.6, s0: 3, s1: 9, r: 0.8, g: 0.93, b: 1, a: 0.6, drag: 0.4, buoy: -6 });
      } else st.mat.color.setRGB(0.18, 0.6, 1).multiplyScalar(1.4);
      if (c.sys.grid && st.flooded === false && c.view.lampPower < 0.5) st.mat.color.multiplyScalar(0.35);
    }
  }

  private gas(id: number) {
    const c = this.ctx, b = c.city.buildings[id]; this.gasN++; this.gasBlasts++;
    c.audio.crash(0.9); c.rig.shake = Math.max(c.rig.shake, Math.min(3, 800 / (c.rig.dist + 200) * 2)); c.banner("GAS MAIN EXPLOSION", 1800); c.log("Gas main explodes in the burning district", "alert");
    for (let k = 0; k < 40; k++) c.fire.emit({ x: b.x + rnd(-8, 8), y: b.y0 + rnd(0, b.h * 0.5), z: b.z + rnd(-8, 8), vx: rnd(-26, 26), vy: rnd(8, 40), vz: rnd(-26, 26), life: rnd(0.8, 1.8), s0: 22, s1: 5, r: 1, g: rnd(0.45, 0.85), b: 0.2, a: 0.95, drag: 0.5, buoy: 3 });
    for (let k = 0; k < 30; k++) c.smoke.emit({ x: b.x + rnd(-8, 8), y: b.y0 + rnd(2, 10), z: b.z + rnd(-8, 8), vx: rnd(-16, 16), vy: rnd(6, 24), vz: rnd(-16, 16), life: rnd(5, 9), s0: 14, s1: 80, r: 0.15, g: 0.14, b: 0.14, a: 0.6, drag: 0.4, buoy: 1.2 });
    for (let k = 0; k < 18; k++) c.debris.spawn(b.x, b.y0 + b.h * 0.5, b.z, rnd(-24, 24), rnd(8, 26), rnd(-24, 24), rnd(0.6, 2));
    for (const n of c.fires.near(b.x, b.z, 55)) { if (c.view.state[n].collapse) continue; if (n === id || Math.random() < 0.28) c.destruction.begin(n, c.city.buildings[n].x - b.x, c.city.buildings[n].z - b.z, "gas explosion"); else if (Math.random() < 0.5) c.fires.ignite(n); }
  }

  private aftershock() {
    const c = this.ctx, e = c.epicenter ?? { x: 60, z: 280 }, mag = Math.max(5, c.stats.magnitude - rnd(1.1, 1.9)); this.aftershocks++;
    c.banner(`AFTERSHOCK  M${mag.toFixed(1)}`, 2200); c.log(`Aftershock M${mag.toFixed(1)}`, "alert");
    c.rig.shake = Math.max(c.rig.shake, 2.2); c.audio.rumble(0.9); setTimeout(() => c.audio.rumble(0), 2500);
    // weakened buildings near the epicentre finish failing
    const weak = c.fires.near(e.x, e.z, 1100).filter((id) => { const st = c.view.state[id]; return !st.collapse && st.damage > 0.35; }).sort(() => Math.random() - 0.5).slice(0, 3 + Math.floor((mag - 5) * 2));
    weak.forEach((id, i) => setTimeout(() => { const b = c.city.buildings[id]; c.destruction.begin(id, rnd(-1, 1), rnd(-1, 1), `aftershock M${mag.toFixed(1)}`); void b; }, i * 450));
  }

  reset() { this.afterT = []; this.gasN = 0; this.gasBlasts = 0; this.aftershocks = 0; this.outageStep = 0; this.eqWas = false; for (const s of this.stations) s.flooded = false; }
  notes(): string[] {
    const out: string[] = [], g = this.ctx.sys.grid;
    if (g && g.outageKm2 > 0.05) out.push(`Blackout over ${g.outageKm2.toFixed(1)} km\u00b2`);
    if (this.floodedStations) out.push(`${this.floodedStations} of ${this.stations.length} metro stations flooded`);
    if (this.aftershocks) out.push(`${this.aftershocks} aftershock${this.aftershocks > 1 ? "s" : ""}`);
    if (this.gasBlasts) out.push(`${this.gasBlasts} gas explosion${this.gasBlasts > 1 ? "s" : ""}`);
    return out;
  }
}
