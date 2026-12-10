import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { clamp, smoothstep } from "../util";
import { riverX } from "../world/terrain";

export interface FloodCalamityApi { launch(mode: string, intensity: number): void }
const g = (t: number, c: number, w: number) => Math.exp(-(((t - c) / w) ** 2));

/** Four flood scenarios on one shallow-water solver. */
export class Flood extends Calamity implements FloodCalamityApi {
  readonly id = "flood"; readonly name = "Flood"; readonly icon = "~"; readonly category = "natural" as const;
  readonly blurb = "Storm surge, monsoon deluge, tsunami or dam burst. Water is simulated cell by cell and flows around buildings.";
  params = [
    { key: "sev", label: "Severity", min: 0.1, max: 1, step: 0.05, value: 0.65, format: (v: number) => `${Math.round(v * 100)}%` },
    { key: "speed", label: "Time compression", min: 2, max: 20, step: 1, value: 8, unit: "x", format: (v: number) => `${v}x` },
  ];
  options = [{ key: "mode", label: "Scenario", value: "surge", options: [{ value: "surge", label: "Cyclone storm surge" }, { value: "monsoon", label: "Monsoon deluge" }, { value: "tsunami", label: "Tsunami" }, { value: "dam", label: "Dam burst" }] }];
  private mode = "surge"; private sev = 0.65; private t = 0; private dur = 400; private announced = new Set<string>(); private chk = 0; private dmgT = 0; private maxLogged = 0;

  launch(mode: string, intensity: number) {
    const o = this.options[0]; o.value = mode; this.params[0].value = clamp(intensity, 0.1, 1); this.start();
  }

  start() {
    const c = this.ctx; const f = c.flood;
    this.mode = this.o("mode"); this.sev = this.p("sev"); this.t = 0; this.elapsed = 0; this.running = true; this.announced.clear(); this.maxLogged = 0;
    const s = this.sev; f.timeScale = this.p("speed"); f.active = true;
    f.rain = 0; f.inflow = 0; f.drain = 0.00002; f.etaFn = null; c.env.stormTarget = 0; c.rain.amount = 0; U.uWind.value = 0;
    switch (this.mode) {
      case "surge": {
        const S = 2 + 7 * s; this.dur = 520;
        f.etaFn = (t) => S * smoothstep(0, 120, t) * (1 - smoothstep(260, 470, t)) + 0.5 * s * Math.sin(t * 0.45) * smoothstep(60, 140, t);
        f.rain = 0.00008 + 0.0002 * s; c.env.stormTarget = 0.5 + 0.5 * s; c.rain.amount = 0.55 + 0.4 * s; c.audio.start();
        c.banner("CYCLONE LANDFALL: STORM SURGE", 3500); c.log(`Storm surge building: peak ${S.toFixed(1)} m above tide`, "alert"); U.uWind.value = 0.4 + 0.6 * s; break;
      }
      case "monsoon": {
        this.dur = 520; f.rain = 0.00012 + 0.0005 * s; f.inflow = 300 + 2600 * s; f.etaFn = (t) => 0.5 + 0.9 * s * smoothstep(0, 200, t);
        c.env.stormTarget = 1; c.rain.amount = 0.6 + 0.4 * s; c.audio.start(); c.banner("EXTREME RAINFALL: MONSOON DELUGE", 3500); c.log("Rain gauges report cloudburst intensity; river rising", "alert"); U.uWind.value = 0.25; break;
      }
      case "tsunami": {
        const A = 3 + 9 * s; this.dur = 520;
        f.etaFn = (t) => A * (-0.3 * g(t, 40, 20) + 1.0 * g(t, 100, 28) + 0.6 * g(t, 200, 32) + 0.35 * g(t, 310, 38));
        c.audio.start(); c.banner("TSUNAMI WARNING: EVACUATE COASTAL ZONES", 4000); c.log(`Tsunami: first crest ${A.toFixed(1)} m offshore, sea level dropping`, "alert"); break;
      }
      case "dam": {
        this.dur = 460; const Q = 3000 + 12000 * s; f.inflow = Q; f.rain = 0.00004; c.env.stormTarget = 0.35; c.rain.amount = 0.2; c.audio.start();
        c.banner("DAM BREACH UPSTREAM", 3500); c.log(`Reservoir breach: ${(Q / 1000).toFixed(1)}k m³/s into the river valley`, "alert"); break;
      }
    }
    c.alertLevel = Math.max(c.alertLevel, 1);
    void riverX;
  }

  update(dt: number) {
    const c = this.ctx, f = c.flood;
    if (this.running) {
      this.t += dt * f.timeScale; this.elapsed = this.t;
      if (this.mode === "dam" && this.t > 100) f.inflow = Math.max(0, f.inflow * Math.exp(-dt * f.timeScale * 0.02));
      if (this.t > this.dur * 0.55 && (this.mode === "surge" || this.mode === "monsoon")) { f.rain *= Math.exp(-dt * f.timeScale * 0.015); c.env.stormTarget = Math.max(0.15, c.env.stormTarget - dt * 0.01 * f.timeScale); c.rain.amount *= Math.exp(-dt * f.timeScale * 0.008); }
      if (this.t > this.dur) { this.running = false; f.inflow = 0; f.rain = 0; c.env.stormTarget = 0; c.rain.amount = 0; U.uWind.value = 0; c.log("Flood event has peaked and is receding", "info"); }
    }
    U.uWet.value += (((c.env.stormTarget > 0.3 || c.rain.amount > 0.1) ? 1 : 0) - U.uWet.value) * Math.min(1, dt * 0.2);
    c.audio.water(clamp(f.stats().maxDepth / 5, 0, 1) * (f.active ? 1 : 0));
    this.chk += dt;
    if (this.chk > 0.5) {
      this.chk = 0; const st = f.stats(); c.stats.floodedKm2 = st.area; c.stats.maxDepth = st.maxDepth;
      const dc = c.city.downtown; const dd = f.depthAt(dc.x, dc.z);
      if (dd > 0.3 && !this.announced.has("dt")) { this.announced.add("dt"); c.log(`Water reaches downtown (${dd.toFixed(1)} m)`, "alert"); c.alertLevel = Math.max(c.alertLevel, 2); }
      if (st.maxDepth > this.maxLogged + 2.5) { this.maxLogged = st.maxDepth; c.log(`Peak inundation depth ${st.maxDepth.toFixed(1)} m · ${st.area.toFixed(2)} km² flooded`, "warn"); }
      if (!this.running && f.etaFn && f.time > this.dur + 100) f.etaFn = null;
      if (!this.running && !f.etaFn && st.area < 0.002 && f.inflow === 0) f.active = false;
    }
    this.dmgT += dt;
    if (this.dmgT > 0.6 && f.active) { this.dmgT = 0; this.structural(); }
  }

  /** fast, deep water sweeps away or undermines weak buildings */
  private structural() {
    const c = this.ctx, f = c.flood, bs = c.city.buildings, q = this.q;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], s = c.view.state[i]; if (s.collapse !== 0) continue;
      const d = f.depthAt(b.x, b.z); if (d < 1.2) continue;
      f.flowAt(b.x, b.z, q); const sp = Math.hypot(q.x, q.y), mom = d * sp * sp;
      s.floodDmg = Math.min(2, s.floodDmg + (0.6 * (0.00045 + mom * 0.012)) / b.capacity * (b.floors < 5 ? 3 : b.floors < 12 ? 1 : 0.25));
      const dm = Math.min(0.55, s.floodDmg * 0.5); if (s.damage < dm) { s.damage = dm; c.view.setAttr(i, "aDamage", dm); }
      if (s.floodDmg > 1.0 && sp > 1.0) c.destruction.begin(i, q.x, q.y, "floodwater force", "pancake");
    }
  }
  private q = new THREE.Vector2();

  stop() { this.running = false; const c = this.ctx; c.flood.inflow = 0; c.flood.rain = 0; c.flood.etaFn = null; c.env.stormTarget = 0; c.rain.amount = 0; U.uWind.value = 0; c.audio.water(0); }
  reset() { this.stop(); const c = this.ctx; c.flood.reset(); c.flood.updateGpu(0); c.flood.active = false; c.stats.floodedKm2 = 0; c.stats.maxDepth = 0; U.uWet.value = 0; }
  status() { const s = this.ctx.flood.stats(); return this.running || this.ctx.flood.active ? `${this.mode} · max ${s.maxDepth.toFixed(1)} m · ${s.area.toFixed(2)} km²` : "idle"; }
}
