import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { clamp, smoothstep } from "../util";
import { groundY } from "../world/terrain";

/** Nuclear detonation: whiteout flash, fireball, expanding dome shockwave, mushroom cloud, total destruction rings. */
export class Atomic extends Calamity {
  readonly id = "atomic"; readonly name = "Atomic Bomb"; readonly icon = "N"; readonly category = "manmade" as const;
  readonly blurb = "A nuclear airburst. Flash, fireball, shockwave and mushroom cloud.";
  needsEpicenter = true;
  private t = 0; private ex = 0; private ez = 0; private gy = 0; private front = 0; private done = new Set<number>();
  private readonly R1 = 520; private readonly R2 = 1100; private readonly R3 = 1900;
  private group = new THREE.Group(); private ball!: THREE.Mesh; private dome!: THREE.Mesh; private ring!: THREE.Mesh;
  private ballMat!: THREE.MeshBasicMaterial; private domeMat!: THREE.MeshBasicMaterial; private ringMat!: THREE.MeshBasicMaterial;
  private accS = 0; private accF = 0;

  init() {
    const mk = (g: THREE.BufferGeometry, color: number, op: number) => {
      const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide });
      return [new THREE.Mesh(g, m), m] as const;
    };
    [this.ball, this.ballMat] = mk(new THREE.SphereGeometry(1, 40, 28), 0xffffff, 1);
    [this.dome, this.domeMat] = mk(new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2), 0xffc890, 0.25);
    [this.ring, this.ringMat] = mk(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2), 0xffe0b0, 0.9);
    this.group.add(this.ball, this.dome, this.ring); this.group.visible = false; this.group.frustumCulled = false;
    this.ctx.scene.add(this.group);
  }

  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.front = 0; this.done.clear(); this.accS = this.accF = 0;
    const e = c.epicenter ?? { x: 60, z: 280 }; this.ex = e.x; this.ez = e.z; this.gy = Math.max(0, groundY(this.ex, this.ez));
    this.group.visible = true; this.group.position.set(this.ex, this.gy, this.ez);
    c.log(`Nuclear detonation at ${Math.round(this.ex)}, ${Math.round(this.ez)} m`, "alert"); c.banner("DETONATION", 3500);
    c.audio.start(); c.audio.thunder(1); c.rig.shake = 9; c.alertLevel = 3; c.slowmo = 0.3;
    c.rig.flyTo(new THREE.Vector3(this.ex, this.gy + 520, this.ez), 3300, 200, 9, 4);
  }

  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; const t = this.t; this.elapsed = t;
    this.front = Math.min(2000, 520 * t); if (t > 5 && c.slowmo < 1) c.slowmo = 1;
    // flash
    c.env.flash = Math.max(c.env.flash, t < 0.5 ? 1 : 0); U.uFlash.value = Math.max(U.uFlash.value, clamp(1.4 - t * 1.2, 0, 1));
    c.rig.shake = Math.max(0, 9 * Math.exp(-t * 0.5) - 0.2);
    // fireball: grows, cools white -> orange -> ember, then rises and fades
    const gr = 330 * (1 - Math.exp(-t * 0.9)), rise = Math.max(0, t - 2) * 55;
    this.ball.scale.setScalar(Math.max(1, gr)); this.ball.position.y = gr * 0.75 + rise;
    const k = smoothstep(0, 9, t); this.ballMat.color.setRGB(1, 1 - 0.55 * k, 1 - 0.95 * k); this.ballMat.opacity = 1 - smoothstep(5, 13, t);
    // shockwave dome + ground ring
    this.dome.scale.setScalar(Math.max(1, this.front)); this.domeMat.opacity = 0.3 * (1 - smoothstep(0.5, 3.8, t)) * smoothstep(0, 0.2, t);
    this.ring.scale.setScalar(Math.max(1, this.front)); this.ringMat.opacity = 0.9 * (1 - smoothstep(2, 3.9, t));
    this.ring.position.y = 3;
    U.uQuake.value.set(this.ex, this.ez, this.front, clamp(1 - t / 4, 0, 1) * 1.1);
    // mushroom cloud: rising stem + billowing cap
    const H = 1500 * (1 - Math.exp(-(t - 0.5) / 9)); const emitting = t > 0.6 && t < 38;
    if (emitting) {
      this.accS += dt * 360; this.accF += dt * 200;
      const stemR = 30 + 70 * smoothstep(0, 20, t);
      while (this.accS >= 1) {
        this.accS--; const a = Math.random() * 6.283, r = Math.sqrt(Math.random());
        const capF = Math.random() < 0.5; const y = capF ? H : Math.random() * H;
        const rr = capF ? 40 + Math.random() * 120 : stemR * r; const g = capF ? 0.26 : 0.17 + 0.12 * (1 - y / Math.max(H, 1));
        c.smoke.emit({ x: this.ex + Math.cos(a) * rr, y: this.gy + y, z: this.ez + Math.sin(a) * rr, vx: capF ? Math.cos(a) * 55 : Math.cos(a) * 3, vy: capF ? 6 : 18, vz: capF ? Math.sin(a) * 55 : Math.sin(a) * 3,
          life: 16 + Math.random() * 10, s0: capF ? 110 : 70, s1: capF ? 330 : 190, r: g * 1.15, g: g * 0.95, b: g * 0.85, a: 0.7, drag: capF ? 0.55 : 0.4, buoy: capF ? 0.3 : 0.9 });
      }
      while (this.accF >= 1) {
        this.accF--; const a = Math.random() * 6.283, y = H * (0.82 + 0.18 * Math.random()), rr = Math.random() * 140; const hot = 1 - smoothstep(6, 26, t);
        c.fire.emit({ x: this.ex + Math.cos(a) * rr, y: this.gy + y, z: this.ez + Math.sin(a) * rr, vx: Math.cos(a) * 40, vy: 4, vz: Math.sin(a) * 40, life: 1.6 + Math.random(), s0: 90, s1: 240, r: 1, g: 0.45 + 0.3 * hot, b: 0.12 * hot, a: 0.8 * hot + 0.1, drag: 0.8, buoy: 3 });
      }
      // ground dust skirt and base fire
      if (t < 12) for (let i = 0; i < 6; i++) { const a = Math.random() * 6.283, rr = Math.min(this.front, 700) * (0.4 + 0.6 * Math.random());
        c.smoke.emit({ x: this.ex + Math.cos(a) * rr, y: this.gy + 8, z: this.ez + Math.sin(a) * rr, vx: Math.cos(a) * 40, vy: 8, vz: Math.sin(a) * 40, life: 8, s0: 60, s1: 220, r: 0.4, g: 0.34, b: 0.28, a: 0.6, drag: 0.5, buoy: 0.5 }); }
    }
    // structural effects as the front passes
    for (const b of c.city.buildings) {
      if (this.done.has(b.id)) continue; const r = Math.hypot(b.x - this.ex, b.z - this.ez);
      if (r > this.front) continue; this.done.add(b.id);
      const s = c.view.state[b.id]; if (s.collapse !== 0 || r > this.R3) continue;
      const load = Math.pow(1 - r / this.R3, 1.25) * 2.2 / b.capacity * (b.kind === 0 ? 1.15 : 1);
      s.damage = Math.min(1.2, s.damage + load); c.view.setAttr(b.id, "aDamage", Math.min(1, s.damage));
      const dx = b.x - this.ex, dz = b.z - this.ez;
      if (r < this.R1 || s.damage >= 1) c.destruction.begin(b.id, dx, dz, "nuclear blast", r < this.R2 ? "topple" : undefined);
      if (r < this.R3 * 0.85 && Math.random() < 0.55) c.fires.ignite(b.id);
    }
    if (t > 40) { this.running = false; this.group.visible = false; U.uQuake.value.w = 0; c.log("Fallout settles. Fires and ruin remain.", "info"); }
  }

  stop() { this.running = false; this.ctx.slowmo = 1; this.group.visible = false; U.uQuake.value.set(0, 0, 0, 0); }
  status() { return this.running ? `shock front ${Math.round(this.front)} m` : "idle"; }
}
