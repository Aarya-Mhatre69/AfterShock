import * as THREE from "three";
import { Calamity } from "./base";
import { NEAR_MIN, NEAR_SPAN } from "../config";
import { clamp, smoothstep } from "../util";
import { U } from "../render/shared";
import { coastZ, groundY } from "../world/terrain";
import type { FloodCalamityApi } from "./flood";

const VS = 380;          // visual S-wave speed (m/s): slow enough to watch the front sweep the city
const RATE = 100;        // ground-motion samples per second
const SIG_LEN = 90;      // seconds of synthetic ground motion

interface Shock { t0: number; scale: number; dur: number }
interface Seg { x0: number; z0: number; x1: number; z1: number; w: number; d: number }

export class Earthquake extends Calamity {
  readonly id = "earthquake"; readonly name = "Earthquake"; readonly icon = "M"; readonly category = "natural" as const;
  readonly blurb = "A rupture beneath the city. Seismic waves sweep outwards; buildings resonate, crack and collapse, fires follow.";
  needsEpicenter = true;
  params = [{ key: "mag", label: "Magnitude", min: 5, max: 9.5, step: 0.1, value: 7.4, unit: "Mw", format: (v: number) => v.toFixed(1) }];
  toggles = [{ key: "aftershocks", label: "Aftershocks", value: true }, { key: "fires", label: "Post-quake fires", value: true }, { key: "tsunami", label: "Tsunami if offshore", value: true }];

  private t = 0; private M = 7; private ex = 0; private ez = 0; private shocks: Shock[] = []; private total = 0;
  private sigX = new Float32Array(SIG_LEN * RATE); private sigZ = new Float32Array(SIG_LEN * RATE); private sigY = new Float32Array(SIG_LEN * RATE);
  private r!: Float32Array; private site!: Float32Array; private w!: Float32Array; private zeta!: Float32Array; private lastDmg!: Float32Array;
  private segs: Seg[] = []; private segPtr = 0; private crackDirty = 0; private lastCrackDraw = 0;
  private pendingFires: { t: number; id: number }[] = []; private tsunamiAt = -1; private tsunamiDone = false;
  private statT = 0; private ringAcc = 0;

  init() {
    const n = this.ctx.city.buildings.length; this.r = new Float32Array(n); this.site = new Float32Array(n); this.w = new Float32Array(n); this.zeta = new Float32Array(n); this.lastDmg = new Float32Array(n);
  }

  private makeSignal() {
    const M = this.M, fg = clamp(2.3 - 0.26 * (M - 5), 0.7, 2.3);
    const comps: { f: number; a: number; ph: number; ph2: number }[] = [];
    for (let k = 0; k < 9; k++) { const f = fg * (0.4 + 1.5 * Math.random()); comps.push({ f, a: 1 / (1 + (f / fg) ** 2), ph: Math.random() * 6.28, ph2: Math.random() * 6.28 }); }
    const lp = smoothstep(6, 8.3, M);
    for (let k = 0; k < 3; k++) comps.push({ f: 0.2 + Math.random() * 0.25, a: 0.9 * lp, ph: Math.random() * 6.28, ph2: Math.random() * 6.28 });
    let mx = 0.001;
    for (let i = 0; i < SIG_LEN * RATE; i++) {
      const tt = i / RATE; let x = 0, z = 0, y = 0;
      for (const c of comps) { x += c.a * Math.sin(6.2832 * c.f * tt + c.ph); z += c.a * Math.sin(6.2832 * c.f * tt + c.ph2 + 1.3); y += c.a * Math.sin(6.2832 * c.f * 1.7 * tt + c.ph * 2) * 0.4; }
      this.sigX[i] = x; this.sigZ[i] = z; this.sigY[i] = y; mx = Math.max(mx, Math.abs(x), Math.abs(z));
    }
    for (let i = 0; i < this.sigX.length; i++) { this.sigX[i] /= mx; this.sigZ[i] /= mx; this.sigY[i] /= mx; }
  }
  private samp(a: Float32Array, t: number) { const x = clamp(t, 0, SIG_LEN - 1) * RATE, i = Math.floor(x), f = x - i; return a[i] * (1 - f) + a[Math.min(i + 1, a.length - 1)] * f; }

  private shockEnv(tl: number, s: Shock) {
    const t = tl - s.t0; if (t < 0 || t > s.dur * 2.2) return 0;
    return s.scale * smoothstep(0, 1.4, t) * Math.exp(-Math.max(0, t - s.dur * 0.42) / (s.dur * 0.3));
  }
  private env(tl: number) { let e = 0; for (const s of this.shocks) e = Math.max(e, this.shockEnv(tl, s)); return e; }
  private I(r: number) { const Ieq = clamp((this.M - 4.2) / 4.3, 0.05, 1.35), attn = Math.max(320, 650 + 380 * (this.M - 5)); return Ieq * Math.exp(-r / attn); }

  start() {
    const c = this.ctx, M = (this.M = this.p("mag"));
    this.stop();
    this.running = true; this.t = 0; this.elapsed = 0;
    const e = c.epicenter ?? { x: -40, z: 140 }; this.ex = e.x; this.ez = e.z;
    const D = 6 + (M - 4.5) * 5;
    this.shocks = [{ t0: 0, scale: 1, dur: D }];
    if (this.t_("aftershocks")) { this.shocks.push({ t0: D + 18, scale: 0.45, dur: 7 }, { t0: D + 40, scale: 0.3, dur: 6 }); }
    this.total = Math.max(...this.shocks.map((s) => s.t0 + s.dur * 2)) + 8;
    this.makeSignal();
    const bs = c.city.buildings;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], gy = b.y0;
      this.r[i] = Math.hypot(b.x - this.ex, b.z - this.ez);
      this.site[i] = 1 + 0.6 * (1 - smoothstep(1.5, 8, gy));
      const T0 = Math.max(0.12, 0.1 * b.floors * (b.kind === 3 ? 0.35 : 1)); this.w[i] = (2 * Math.PI) / T0; this.zeta[i] = 0.05;
    }
    this.buildCracks(); this.segPtr = 0; this.crackDirty = 0;
    this.pendingFires = []; this.tsunamiDone = false; this.tsunamiAt = -1;
    const offshore = this.ez > coastZ(this.ex) + 60;
    if (this.t_("tsunami") && offshore && M >= 7.0) this.tsunamiAt = 32;
    c.stats.magnitude = M; c.audio.start();
    c.log(`Mw ${M.toFixed(1)} rupture ${offshore ? "offshore" : "beneath the city"}`, "alert");
    c.banner(`Mw ${M.toFixed(1)} EARTHQUAKE`, 3200); c.alertLevel = Math.max(c.alertLevel, 1);
    c.traffic.freeze(true);
  }
  private t_(k: string) { return this.tog(k); }

  private buildCracks() {
    this.segs = []; const rnd = Math.random, dirA = rnd() * Math.PI;
    const add = (x0: number, z0: number, x1: number, z1: number, w: number) => this.segs.push({ x0, z0, x1, z1, w, d: Math.min(Math.hypot(x0 - this.ex, z0 - this.ez), Math.hypot(x1 - this.ex, z1 - this.ez)) });
    const branch = (x: number, z: number, a: number, len: number, w: number, depth: number) => {
      let cx = x, cz = z, ca = a;
      for (let i = 0; i < len / 12; i++) { ca += (rnd() - 0.5) * 0.7; const nx = cx + Math.cos(ca) * 12, nz = cz + Math.sin(ca) * 12; add(cx, cz, nx, nz, w); cx = nx; cz = nz; if (depth < 2 && rnd() < 0.08) branch(cx, cz, ca + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd()), len * 0.5, w * 0.6, depth + 1); }
    };
    for (const sgn of [-1, 1]) {
      let cx = this.ex, cz = this.ez, ca = dirA + (sgn < 0 ? Math.PI : 0);
      for (let k = 0; k < 140; k++) { ca += (rnd() - 0.5) * 0.28; const nx = cx + Math.cos(ca) * 18, nz = cz + Math.sin(ca) * 18; add(cx, cz, nx, nz, 1); cx = nx; cz = nz; if (rnd() < 0.22) branch(cx, cz, ca + (rnd() < 0.5 ? 1 : -1) * (0.6 + rnd() * 0.8), 40 + rnd() * 100, 0.6, 1); }
    }
    for (let k = 0; k < 90; k++) { const a = rnd() * 6.28, r = 40 + rnd() * 900; branch(this.ex + Math.cos(a) * r, this.ez + Math.sin(a) * r, rnd() * 6.28, 30 + rnd() * 70, 0.5, 1); }
    this.segs.sort((a, b) => a.d - b.d);
  }
  private drawCracks(front: number) {
    const g = this.ctx.crack.canvas.getContext("2d")!, S = this.ctx.crack.canvas.width, k = S / NEAR_SPAN;
    g.lineCap = "round"; g.strokeStyle = "rgba(0,0,0,1)"; let n = 0;
    while (this.segPtr < this.segs.length && this.segs[this.segPtr].d < front) {
      const s = this.segs[this.segPtr++]; const I = this.I(s.d);
      g.lineWidth = (0.9 + 2.2 * I) * s.w * Math.max(0.6, k / 0.78); g.beginPath(); g.moveTo((s.x0 - NEAR_MIN) * k, (s.z0 - NEAR_MIN) * k); g.lineTo((s.x1 - NEAR_MIN) * k, (s.z1 - NEAR_MIN) * k); g.stroke(); n++;
    }
    if (n) this.crackDirty = 1;
  }

  update(dt: number) {
    if (!this.running) return;
    const c = this.ctx, bs = c.city.buildings, view = c.view; this.t += dt; this.elapsed = this.t;
    const t = this.t, rS = VS * t;
    U.uQuake.value.set(this.ex, this.ez, rS, clamp(1.2 - t / (this.total * 0.9), 0, 1) * this.I(rS * 0.6 + 1) * 1.3);
    this.lastCrackDraw += dt; if (this.segPtr < this.segs.length || this.crackDirty) { this.drawCracks(rS * 0.92); if (this.crackDirty && this.lastCrackDraw > 0.2) { c.crack.tex.needsUpdate = true; this.crackDirty = 0; this.lastCrackDraw = 0; } }
    // sweeping dust along the wave front
    this.ringAcc += dt * 70; while (this.ringAcc >= 1 && rS < 1900) { this.ringAcc--; const a = Math.random() * 6.28, x = this.ex + Math.cos(a) * rS, z = this.ez + Math.sin(a) * rS; if (Math.abs(x) < 1250 && Math.abs(z) < 1250) { const y = groundY(x, z); if (y > 0.8) c.smoke.emit({ x, y: y + 1, z, vy: 2 + Math.random() * 3, vx: (Math.random() - 0.5) * 3, vz: (Math.random() - 0.5) * 3, life: 2.5 + Math.random() * 1.5, s0: 12, s1: 40, r: 0.6, g: 0.55, b: 0.46, a: 0.22 * this.I(rS), drag: 0.6, buoy: 1 }); } }

    let peak = 0;
    const tgt = c.rig.target, rT = Math.hypot(tgt.x - this.ex, tgt.z - this.ez);
    const shakeAmp = this.I(rT) * this.env(t - rT / VS);
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], s = view.state[i];
      if (s.collapse !== 0) continue;
      const tl = t - this.r[i] / VS;
      if (tl < -0.1 && !s.dynamic) continue;
      const amp = this.I(this.r[i]) * this.site[i] * this.env(tl);
      if (amp < 0.0015 && !s.dynamic) continue;
      peak = Math.max(peak, amp);
      const A = amp * 9.8 * 0.55, H = Math.max(b.h, 8), w = this.w[i], w2 = w * w, z2 = 2 * this.zeta[i] * w, h = dt * 0.5;
      const ts = Math.max(0, tl);
      for (let k = 0; k < 2; k++) {
        const ax = this.samp(this.sigX, ts) * A, az = this.samp(this.sigZ, ts) * A;
        s.vx += (-w2 * s.sx - z2 * s.vx - ax) * h; s.sx += s.vx * h; s.vz += (-w2 * s.sz - z2 * s.vz - az) * h; s.sz += s.vz * h;
      }
      const lim = 0.1 * H; s.sx = clamp(s.sx, -lim, lim); s.sz = clamp(s.sz, -lim, lim);
      s.shx = this.samp(this.sigX, ts) * amp * 0.5; s.shz = this.samp(this.sigZ, ts) * amp * 0.5; s.shy = this.samp(this.sigY, ts) * amp * 0.12;
      const drift = Math.hypot(s.sx, s.sz) / H, cap = b.capacity;
      const dd = Math.pow(Math.max(0, drift / (0.0075 * cap) - 0.5), 2) * 0.18 + Math.pow(Math.max(0, A / 9.8 / (0.5 * cap) - 0.5), 2) * 0.6;
      s.damage = Math.min(1.2, s.damage + dd * dt);
      if (Math.abs(s.damage - this.lastDmg[i]) > 0.03) { this.lastDmg[i] = s.damage; view.setAttr(i, "aDamage", Math.min(1, s.damage)); }
      s.dynamic = true;
      if (s.damage >= 1) { this.beginCollapse(i); continue; }
      if (tl > this.total && Math.hypot(s.sx, s.sz) < 0.01) { s.dynamic = false; s.sx = s.sz = s.vx = s.vz = s.shx = s.shz = s.shy = 0; }
      view.writeMatrices(b);
    }
    c.stats.peakGround = Math.max(c.stats.peakGround * 0.995, peak);
    c.rig.shake = shakeAmp * (0.15 + c.rig.dist * 0.0022); c.audio.rumble(clamp(shakeAmp * 1.4 + peak * 0.5, 0, 1.2));
    c.env.flash = Math.max(c.env.flash, 0);

    // scheduled consequences
    for (let k = this.pendingFires.length - 1; k >= 0; k--) if (this.pendingFires[k].t <= t) { const id = this.pendingFires[k].id; this.pendingFires.splice(k, 1); if (c.fires.ignite(id)) { if (c.stats.burning < 4) c.log("Gas-main fire ignites in the rubble", "warn"); c.alertLevel = Math.max(c.alertLevel, 2); } }
    if (this.tsunamiAt > 0 && !this.tsunamiDone && t >= this.tsunamiAt) {
      this.tsunamiDone = true; const fl = c.calamities.get("flood") as unknown as FloodCalamityApi | undefined;
      if (fl) { fl.launch("tsunami", clamp((this.M - 6.5) / 2.5, 0.3, 1)); c.log("Seafloor uplift: TSUNAMI generated, landfall expected", "alert"); c.banner("TSUNAMI WARNING", 4000); }
    }
    this.statT += dt;
    if (this.statT > 0.5) { this.statT = 0; let dmg = 0; for (let i = 0; i < bs.length; i++) if (view.state[i].collapse === 0 && view.state[i].damage > 0.35) dmg++; c.stats.damaged = dmg; }
    if (t > this.total) { this.running = false; U.uQuake.value.w = 0; c.rig.shake = 0; c.audio.rumble(0); c.traffic.freeze(false); c.log("Shaking has stopped. Assessing damage.", "info"); }
  }

  private beginCollapse(i: number) {
    const c = this.ctx, b = c.city.buildings[i];
    const a = Math.atan2(b.z - this.ez, b.x - this.ex) + (Math.random() - 0.5) * 1.2;
    if (!c.destruction.begin(i, Math.cos(a), Math.sin(a), "seismic shaking")) return;
    if (this.t_("fires") && Math.random() < 0.3) this.pendingFires.push({ t: this.t + 3 + Math.random() * 45, id: i });
  }

  stop() {
    this.running = false; U.uQuake.value.set(0, 0, 0, 0); this.ctx.rig.shake = 0; this.ctx.audio.rumble(0); this.ctx.traffic.freeze(false);
    for (const s of this.ctx.view.state) if (s.collapse === 0 && s.dynamic) { s.dynamic = false; s.sx = s.sz = s.vx = s.vz = s.shx = s.shz = s.shy = 0; }
  }
  reset() {
    this.stop(); const g = this.ctx.crack.canvas.getContext("2d")!; g.clearRect(0, 0, 4096, 4096); this.ctx.crack.tex.needsUpdate = true; this.segs = []; this.segPtr = 0; this.pendingFires = [];
  }
  status() { return this.running ? `Mw ${this.M.toFixed(1)} · wave front ${(Math.min(this.t * VS, 9999) / 1000).toFixed(1)} km` : "idle"; }
}
void THREE;
