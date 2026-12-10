import * as THREE from "three";
import type { Ctx } from "../core";

/**
 * Layers the procedural sound design on top of what is happening: helicopter rotors that get louder as they fly past,
 * distant sirens, fire crackle, crowd screams, two-way radio chatter, wind, and a city hum that fades when things go wrong.
 */
export class Soundscape {
  private t = 0; private radioT = 4; private screamT = 2; private prevCas = 0; private fireD = 1e9; private fireScan = 0; private sirenMine = false; private lastCollapsed = 0;
  private cam = new THREE.Vector3();
  constructor(private ctx: Ctx, private heliPos: () => { x: number; y: number; z: number }[], private units: () => number, private fleeing: () => number) {}

  update(dt: number, real: number, slow: number) {
    const c = this.ctx, a = c.audio, s = c.stats; this.t += real; this.cam.copy(c.camera.position);
    let active = s.burning > 0 || s.collapsed > 0 || c.flood.active; for (const k of c.calamities.values()) if (k.running) active = true;
    // helicopter rotors: loudest when one is close to the camera
    let dh = 1e9; for (const h of this.heliPos()) dh = Math.min(dh, Math.hypot(h.x - this.cam.x, h.y - this.cam.y, h.z - this.cam.z));
    a.rotor(dh < 1e8 ? Math.max(0.1, Math.min(1, 1.15 - dh / 1100)) * 0.38 : 0);
    // fire crackle by distance to nearest fire
    this.fireScan -= real; if (this.fireScan <= 0) { this.fireScan = 0.6; this.fireD = 1e9; for (const f of c.fires.fires.keys()) { const b = c.city.buildings[f]; this.fireD = Math.min(this.fireD, Math.hypot(b.x - this.cam.x, b.z - this.cam.z)); } }
    if (this.fireD < 1500) { const l = Math.min(1, 380 / (this.fireD + 60)) * Math.min(1, s.burning / 12 + 0.2); const n = l * 40 * real; for (let i = 0; i < Math.floor(n) + (Math.random() < n % 1 ? 1 : 0); i++) a.crackle(l * 0.55); }
    // sirens while crews are out
    { const pos = (c.sys.responders?.positions?.() ?? []) as { x: number; z: number }[]; let bd = 1e9, bx = 0, bz = 0; for (const p of pos) { const d = Math.hypot(p.x - this.cam.x, p.z - this.cam.z); if (d < bd) { bd = d; bx = p.x; bz = p.z; } }
      if (bd < 1e8) { const me = c.camera.matrixWorld.elements, rx = me[0], rz = me[2], dx = (bx - this.cam.x) / (bd + 1), dz = (bz - this.cam.z) / (bd + 1); a.sirenSpatial(dx * rx + dz * rz, Math.max(0.15, Math.min(1, 1.2 - bd / (500 + this.cam.y * 0.6)))); } else a.sirenSpatial(0, 0.6); }
    const want = this.units() > 0 || c.alertLevel > 0.5;
    if (want && !a.sirenOn) { a.siren(true); this.sirenMine = true; } else if (!want && this.sirenMine) { a.siren(false); this.sirenMine = false; }
    // screams, from people fleeing or being caught
    const fl = this.fleeing(); const died = s.casualties - this.prevCas; this.prevCas = s.casualties;
    this.screamT -= real; if (this.screamT <= 0 && (fl > 0 || died > 0)) { this.screamT = 0.5 + Math.random() * 1.6 / Math.max(0.3, Math.min(3, fl / 40 + (died > 0 ? 2 : 0))); a.scream(Math.min(1, 0.35 + fl / 120 + died * 0.2)); }
    // radio chatter
    this.radioT -= real; if (this.radioT <= 0 && (this.units() > 0 || active)) { this.radioT = 3 + Math.random() * 6; a.radio(); }
    if (s.collapsed - this.lastCollapsed > 25) { this.lastCollapsed = s.collapsed; if (this.radioT > 1.5) this.radioT = 0.6; }
    // wind: storm + tornado proximity
    const tor = c.calamities.get("tornado") as unknown as { running: boolean; pos: { x: number; z: number } } | undefined;
    let w = c.env.storm * 0.5; if (tor?.running) w = Math.max(w, Math.min(1, 1.2 - Math.hypot(tor.pos.x - this.cam.x, tor.pos.z - this.cam.z) / 1400));
    a.wind(w);
    // calm city hum fades out in a crisis; walking at street level makes it louder
    const walk = c.rig.mode === "walk"; a.hum((active ? 0.12 : 0.5) * (walk ? 1.6 : 1) * Math.max(0.2, 1 - this.cam.y / 1500));
    a.muffle(Math.max(0, 1 - slow) * 0.8);
  }
}
