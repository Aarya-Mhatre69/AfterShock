import type { Ctx } from "../core";

interface Mission { name: string; brief: string; cal: string; at: { x: number; z: number }; set: Record<string, number>; prep: number }
export const MISSIONS: Mission[] = [
  { name: "Quake drill", brief: "A magnitude 7 quake will hit Downtown", cal: "earthquake", at: { x: 80, z: 320 }, set: { mag: 7 }, prep: 25 },
  { name: "Harbour storm", brief: "A category 3 cyclone is making landfall", cal: "cyclone", at: { x: 200, z: 700 }, set: { cat: 3 }, prep: 25 },
  { name: "Dry summer", brief: "A wind-driven wildfire is heading for the hill suburbs", cal: "wildfire", at: { x: 120, z: -560 }, set: { wind: 14 }, prep: 30 },
  { name: "Missile alert", brief: "A missile salvo is inbound on Downtown", cal: "missile", at: { x: 90, z: 300 }, set: { n: 8 }, prep: 20 },
];

/** Scenario missions: a preparation window to place defences, then a scripted calamity, then a score. */
export class Missions {
  idx = -1; phase: "idle" | "prep" | "run" | "done" = "idle"; private t = 0; private quiet = 0;
  constructor(private ctx: Ctx, private reset: () => void, private total: () => number) {}
  next() { this.start((this.idx + 1) % MISSIONS.length); }
  start(i: number) {
    const c = this.ctx, m = MISSIONS[i]; this.idx = i; this.reset(); this.phase = "prep"; this.t = m.prep; this.quiet = 0;
    c.banner(`MISSION: ${m.name.toUpperCase()}`, 3200); c.log(`${m.brief}. ${m.prep} s to prepare: open the Defend tab and place stations and defences`, "info");
  }
  update(dt: number) {
    if (this.phase === "idle" || this.phase === "done") return; const c = this.ctx, m = MISSIONS[this.idx];
    if (this.phase === "prep") {
      const was = Math.ceil(this.t); this.t -= dt; if (Math.ceil(this.t) !== was && this.t > 0 && this.t < 6) c.banner(`Incoming in ${Math.ceil(this.t)}`, 900);
      if (this.t <= 0) { const cal = c.calamities.get(m.cal)!; for (const [k, v] of Object.entries(m.set)) { const p = cal.params.find((x) => x.key === k); if (p) p.value = v; } c.epicenter = m.at; cal.start(); this.phase = "run"; this.t = 0; }
      return;
    }
    this.t += dt; const cal = c.calamities.get(m.cal)!, busy = cal.running || c.stats.burning > 0 || c.flood.active || (c.sys.grid?.zones.length ?? 0) > 0;
    this.quiet = busy ? 0 : this.quiet + dt;
    if (this.t > 20 && this.quiet > 8) this.finish();
  }
  private finish() {
    const c = this.ctx, s = c.stats, m = MISSIONS[this.idx], loss = s.collapsed / this.total(), score = Math.max(0, Math.round(100 - 140 * loss - 150 * (s.casualties / 760) + Math.min(20, s.saved * 0.3 + s.rescued * 0.02)));
    const g = score >= 90 ? "A" : score >= 75 ? "B" : score >= 60 ? "C" : score >= 40 ? "D" : "F"; this.phase = "done";
    c.banner(`MISSION COMPLETE · GRADE ${g}`, 5000); c.log(`${m.name}: score ${score}/100 (grade ${g}) · ${s.collapsed} buildings lost · ${s.rescued} rescued`, "info");
  }
  status() { return this.phase === "prep" ? `Prep ${Math.ceil(this.t)} s` : this.phase === "run" ? MISSIONS[this.idx].name : ""; }
}
