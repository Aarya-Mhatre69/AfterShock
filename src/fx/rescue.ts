import * as THREE from "three";
import type { Ctx } from "../core";
import { groundY } from "../world/terrain";

interface Heli { g: THREE.Group; rotor: THREE.Object3D; tail: THREE.Object3D; x: number; y: number; z: number; yaw: number; target: number; hold: number; drop: number; orbit: number; cx: number; cz: number; lift?: number }

const mat = (c: string, m = 0.3) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: m });

/** Rescue helicopters: fly to the nearest burning building, hover and douse it. */
export class Rescue {
  readonly group = new THREE.Group();
  private units: Heli[] = [];
  private dropAcc = 0;
  constructor(private ctx: Ctx) { ctx.scene.add(this.group); }

  private build(): Heli {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12).scale(1.7, 1.4, 3.4), mat("#e8eef2")); g.add(body);
    const stripe = new THREE.Mesh(new THREE.SphereGeometry(1.02, 16, 12, 0, Math.PI * 2, 1.3, 0.45).scale(1.7, 1.4, 3.4), mat("#c9363a")); g.add(stripe);
    const glass = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 10, 0, Math.PI * 2, 0, 1.2).scale(1.45, 1.1, 1.6).translate(0, 0.5, 1.9), new THREE.MeshStandardMaterial({ color: "#24425a", roughness: 0.1, metalness: 0.7 })); g.add(glass);
    const boom = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 6.5).translate(0, 0.4, -6), mat("#e8eef2")); g.add(boom);
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.8, 1.2).translate(0, 1.2, -9), mat("#c9363a")); g.add(fin);
    const skid = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.12, 5).translate(0, -1.7, 0.2), mat("#394450")); g.add(skid);
    const rotor = new THREE.Group(); const bladeM = new THREE.MeshBasicMaterial({ color: 0x1b222a, transparent: true, opacity: 0.35, depthWrite: false });
    for (let k = 0; k < 2; k++) rotor.add(new THREE.Mesh(new THREE.BoxGeometry(11, 0.05, 0.4), bladeM).rotateY(k * Math.PI / 2));
    rotor.position.y = 1.9; g.add(rotor);
    const tail = new THREE.Group(); tail.add(new THREE.Mesh(new THREE.BoxGeometry(0.05, 2.2, 0.25), bladeM)); tail.position.set(0.3, 1.6, -9); g.add(tail);
    g.scale.setScalar(2.2); g.traverse((o) => { o.castShadow = true; });
    this.group.add(g);
    return { g, rotor, tail, x: 0, y: 0, z: 0, yaw: 0, target: -1, hold: 0, drop: 0, orbit: Math.random() * 6.28, cx: 0, cz: 0 };
  }

  /** send a helicopter in from the edge to patrol around (x, z) */
  spawn(x: number, z: number) {
    if (this.units.length >= 6) return;
    const pads = (this.ctx.sys.civic?.pads ?? []) as { x: number; y: number; z: number }[], hp = pads.length ? pads.reduce((b, p) => ((p.x - x) ** 2 + (p.z - z) ** 2 < (b.x - x) ** 2 + (b.z - z) ** 2 ? p : b)) : undefined, h = this.build(); h.cx = x; h.cz = z;
    if (hp) { h.x = hp.x; h.z = hp.z; h.y = hp.y + 1.8; h.yaw = Math.atan2(x - hp.x, z - hp.z); } else { const a = Math.random() * 6.28; h.x = x + Math.cos(a) * 1900; h.z = z + Math.sin(a) * 1900; h.y = 230; }
    h.lift = hp ? 0 : 1; this.units.push(h);
  }

  private armT = 0; private waveT = 0;
  /** Called every frame. Once a disaster is under way, crews are dispatched on their own and scale with the fires. */
  auto(dt: number, active: boolean) {
    const c = this.ctx;
    if (active) this.armT += dt;
    if (this.armT < 6) return;
    this.waveT -= dt; if (this.waveT > 0) return; this.waveT = 3.5;
    const want = Math.min(6, 2 + Math.floor(c.stats.burning / 14) + (c.stats.collapsed > 40 ? 1 : 0));
    if (this.units.length < want) {
      if (this.units.length === 0) c.banner(c.sys.civic ? "CREWS LAUNCHING FROM DMC" : "RESCUE CREWS INBOUND", 2200);
      const cx = c.epicenter?.x ?? 60, cz = c.epicenter?.z ?? 280; this.spawn(cx + (Math.random() - 0.5) * 400, cz + (Math.random() - 0.5) * 400);
    }
  }

  update(dt: number) {
    const c = this.ctx;
    for (const h of this.units) {
      h.rotor.rotation.y += dt * 38; h.tail.rotation.x += dt * 45;
      // pick a target if idle
      if (h.target < 0 || !c.fires.fires.has(h.target)) {
        h.target = -1; let best = 1e9;
        for (const id of c.fires.fires.keys()) { const b = c.city.buildings[id]; const d = Math.hypot(b.x - h.x, b.z - h.z); if (d < best && !this.units.some((u) => u !== h && u.target === id)) { best = d; h.target = id; } }
        h.hold = 0; h.drop = 0;
      }
      // lift-off from the helipad: rise straight up before heading out
      if (h.lift !== undefined && h.lift < 1) { h.lift = Math.min(1, h.lift + dt / 4.5); h.y += dt * 14 * (1 - h.lift * 0.4); h.g.position.set(h.x, h.y, h.z); h.g.rotation.set(0, h.yaw, 0); continue; }
      let tx: number, ty: number, tz: number, spd = 60;
      if (h.target >= 0) { const b = c.city.buildings[h.target]; tx = b.x; tz = b.z; ty = b.y0 + b.h + 48; }
      else { h.orbit += dt * 0.25; tx = h.cx + Math.cos(h.orbit) * 160; tz = h.cz + Math.sin(h.orbit) * 160; ty = Math.max(0, groundY(tx, tz)) + 110; spd = 42; }
      const dx = tx - h.x, dz = tz - h.z, dy = ty - h.y, d = Math.hypot(dx, dz);
      const step = Math.min(d, spd * dt); if (d > 0.5) { h.x += (dx / d) * step; h.z += (dz / d) * step; }
      h.y += Math.sign(dy) * Math.min(Math.abs(dy), 28 * dt);
      const want = d > 6 ? Math.atan2(dx, dz) : h.yaw; let da = want - h.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); h.yaw += da * Math.min(1, dt * 2.5);
      h.g.position.set(h.x, h.y + Math.sin(performance.now() * 0.003) * 0.4, h.z); h.g.rotation.set(d > 6 ? 0.18 : 0, h.yaw, -da * 0.25);
      // douse
      if (h.target >= 0 && d < 28) {
        h.hold += dt; this.dropAcc += dt * 70;
        while (this.dropAcc >= 1) { this.dropAcc--; c.smoke.emit({ x: h.x + (Math.random() - 0.5) * 6, y: h.y - 4, z: h.z + (Math.random() - 0.5) * 6, vx: (Math.random() - 0.5) * 5, vy: -26, vz: (Math.random() - 0.5) * 5, life: 1.7, s0: 5, s1: 26, r: 0.78, g: 0.9, b: 1, a: 0.55, drag: 0.12, buoy: 0 }); }
        if (h.hold > 3) { const b = c.city.buildings[h.target]; for (const n of c.fires.near(b.x, b.z, 34)) c.fires.extinguish(n); h.target = -1; }
      }
    }
  }

  get count() { return this.units.length; }
  positions() { return this.units.map((u) => ({ x: u.x, z: u.z, y: u.y, yaw: u.yaw })); }
  reset() { for (const u of this.units) this.group.remove(u.g); this.units = []; this.armT = 0; this.waveT = 0; }
}
