import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ctx } from "../core";
import { U } from "./shared";
import { coastZ, groundY, riverX } from "../world/terrain";

type Kind = "lighthouse" | "crane" | "tower" | "ship";
interface Mark {
  kind: Kind; name: string; g: THREE.Group; x: number; z: number; h: number; fall: 0 | 1 | 2; t: number; ang: number; maxAng: number; dx: number; dz: number; delay: number;
  baseY: number; yaw: number; vx: number; vz: number; aground: boolean; phase: number;
}

export const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z);
export const paint = (g: THREE.BufferGeometry, c: string) => { const col = new THREE.Color(c), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { a[i * 3] = col.r; a[i * 3 + 1] = col.g; a[i * 3 + 2] = col.b; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
export const vcMat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.15 });
export const merge = (gs: THREE.BufferGeometry[]) => mergeGeometries(gs.map((g) => (g.index ? g.toNonIndexed() : g)))!;

/** Cityscape landmarks that react to the calamities: they topple, drown, run aground. */
export class Landmarks {
  readonly group = new THREE.Group();
  private marks: Mark[] = [];
  private beam!: THREE.Mesh; private beacon!: THREE.Mesh; private beaconMat!: THREE.MeshBasicMaterial;
  private chk = 0; private fallen = 0;

  constructor(private ctx: Ctx) {
    ctx.scene.add(this.group);
    this.buildLighthouse(840); this.buildTower(-640, -40); this.buildHarbour(); this.buildDam(); this.finalize();
  }

  private add(kind: Kind, name: string, g: THREE.Group, x: number, z: number, h: number, maxAng = 1.45, onGround = true) {
    const y = onGround ? Math.max(0, groundY(x, z)) : 0;
    g.position.set(x, y, z); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.group.add(g);
    const m: Mark = { kind, name, g, x, z, h, fall: 0, t: 0, ang: 0, maxAng, dx: 0, dz: 1, delay: 0, baseY: y, yaw: g.rotation.y, vx: 0, vz: 0, aground: false, phase: Math.random() * 6.28 };
    this.marks.push(m); return m;
  }

  private buildLighthouse(xx: number) {
    const z = coastZ(xx) - 16, g = new THREE.Group(), parts: THREE.BufferGeometry[] = [];
    const cyl = (r0: number, r1: number, h: number, y: number, c: string, seg = 20) => paint(new THREE.CylinderGeometry(r1, r0, h, seg).translate(0, y + h / 2, 0), c);
    parts.push(paint(box(16, 3, 16, 0, -1, 0), "#7d8790"));
    for (let k = 0; k < 5; k++) parts.push(cyl(5.2 - k * 0.5, 4.7 - k * 0.5, 7, 2 + k * 7, k % 2 ? "#c9363a" : "#eef1f3"));
    parts.push(cyl(5.6, 5.6, 1.1, 37, "#2d3943", 24), cyl(3.2, 3.2, 4.2, 38.1, "#ffe9a8", 16), cyl(3.9, 0.3, 3.2, 42.3, "#c9363a", 16));
    const body = new THREE.Mesh(merge(parts), vcMat()); g.add(body);
    // light + rotating beam
    this.beam = new THREE.Mesh(new THREE.ConeGeometry(9, 520, 14, 1, true).rotateX(-Math.PI / 2).translate(0, 0, 260), new THREE.MeshBasicMaterial({ color: 0xfff1b8, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide }));
    this.beam.position.y = 40; g.add(this.beam);
    const m = this.add("lighthouse", "Lighthouse", g, xx, z, 44, 1.5);
    void m;
  }

  private buildTower(xx: number, zz: number) {
    const g = new THREE.Group(), parts: THREE.BufferGeometry[] = [], H = 74;
    // four legs leaning inward, red/white cross-bars
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const gg = new THREE.CylinderGeometry(0.3, 0.55, H, 5).translate(0, H / 2, 0); gg.rotateZ(-sx * 0.055); gg.rotateX(sz * 0.055); gg.translate(sx * 4.2, 0, sz * 4.2); parts.push(paint(gg, "#cdd4d9"));
    }
    for (let y = 6, i = 0; y < H - 6; y += 9, i++) {
      const w = 4.2 * (1 - (y / H) * 0.9), c = i % 2 ? "#c9363a" : "#eef1f3";
      parts.push(paint(box(w * 2, 0.4, 0.4, 0, y, w), c), paint(box(w * 2, 0.4, 0.4, 0, y, -w), c), paint(box(0.4, 0.4, w * 2, w, y, 0), c), paint(box(0.4, 0.4, w * 2, -w, y, 0), c));
    }
    parts.push(paint(box(1.2, 14, 1.2, 0, H, 0), "#c9363a"), paint(box(5, 2.5, 5, 0, H - 14, 0), "#8793a0"));
    g.add(new THREE.Mesh(merge(parts), vcMat()));
    this.beaconMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a, fog: false });
    this.beacon = new THREE.Mesh(new THREE.SphereGeometry(1.1, 10, 8), this.beaconMat); this.beacon.position.y = H + 14.5; g.add(this.beacon);
    this.add("tower", "Radio tower", g, xx, zz, H + 14, 1.5);
  }

  private buildHarbour() {
    const bx = [-600, -552, -504];
    const cranes = (x: number) => {
      const g = new THREE.Group(), p: THREE.BufferGeometry[] = [], c = "#d4dbe0", o = "#e0903a";
      for (const sx of [-6, 6]) for (const sz of [-4.5, 4.5]) p.push(paint(box(1.2, 36, 1.2, sx, 0, sz), c));
      p.push(paint(box(14, 1.6, 11, 0, 34, 0), c), paint(box(2.4, 2.4, 70, 0, 38, 18), o), paint(box(5, 5, 7, 0, 35, -6), "#5d6b78"));
      p.push(paint(box(16, 0.8, 2, 0, 39.5, 52), "#9fb0bc"), paint(box(0.5, 18, 0.5, 0, 20, 36), "#394450"));
      g.add(new THREE.Mesh(merge(p), vcMat())); return g;
    };
    bx.forEach((x) => { const z = coastZ(x) - 9; const g = cranes(x); this.add("crane", "Harbour crane", g, x, z, 40, 1.25); });
    // container stacks on the quay
    const cols = ["#3d6a8a", "#cfd6db", "#5a7d96", "#8f3b3b", "#c7a14a", "#46606f"], ps: THREE.BufferGeometry[] = [];
    let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let sx = -620; sx < -490; sx += 13) for (let sz = 0; sz < 3; sz++) { const hgt = 1 + Math.floor(r() * 3); for (let k = 0; k < hgt; k++) { const x = sx, z = coastZ(sx) - 24 - sz * 9; ps.push(paint(box(11.5, 2.6, 2.6 * 2, x, Math.max(0, groundY(x, z)) + k * 2.6, z), cols[Math.floor(r() * cols.length)])); } }
    const cm = new THREE.Mesh(merge(ps), vcMat()); cm.castShadow = cm.receiveShadow = true; this.group.add(cm);
    // ships
    const ship = (len: number, cargo: boolean) => {
      const g = new THREE.Group(), p: THREE.BufferGeometry[] = [];
      p.push(paint(box(len * 0.2, 7, len, 0, -2, 0), "#33404b"), paint(box(len * 0.2 - 0.5, 0.5, len, 0, 5, 0), "#aeb8c0"));
      const bow = new THREE.ConeGeometry(len * 0.1 + 0.5, len * 0.18, 4).rotateX(Math.PI / 2).rotateZ(Math.PI / 4).scale(1, 0.55, 1).translate(0, 1.5, len * 0.59); p.push(paint(bow, "#33404b"));
      p.push(paint(box(len * 0.16, 11, len * 0.12, 0, 5, -len * 0.36), "#eef1f3"), paint(box(len * 0.17, 2, len * 0.13, 0, 15, -len * 0.36), "#3d6a8a"));
      if (cargo) for (let i = 0; i < 7; i++) for (let k = 0; k < 3; k++) p.push(paint(box(len * 0.17, 2.6, 7, 0, 5.4 + k * 2.6, -len * 0.2 + i * 9), cols[(i + k * 2) % cols.length]));
      g.add(new THREE.Mesh(merge(p), vcMat())); return g;
    };
    const spots: [number, number, number, boolean][] = [[-585, 62, 130, true], [-515, 70, 110, true], [-60, 340, 170, true], [300, 520, 90, false]];
    for (const [x, off, len, cargo] of spots) { const z = coastZ(x) + off; const g = ship(len, cargo); g.rotation.y = Math.PI / 2 + (cargo ? 0 : 0.5) + (x > -100 ? 0.3 : 0); const m = this.add("ship", "Ship", g, x, z, 20, 0.5, false); m.baseY = 0; g.position.y = 0; g.rotation.y = x < -300 ? Math.PI / 2 : 0.4; m.yaw = g.rotation.y; }
  }

  private dam: { gate: THREE.Mesh; x: number; y: number; z: number; burst: number } | null = null;
  private buildDam() {
    const z = -700, x = riverX(z), y = Math.max(groundY(x, z), 0) - 1.5, g = new THREE.Group();
    const conc = vcMat(), parts: THREE.BufferGeometry[] = [];
    parts.push(paint(box(46, 26, 14, -48, -2, 0), "#aeb8c0"), paint(box(46, 26, 14, 48, -2, 0), "#aeb8c0"), paint(box(8, 34, 8, -70, -2, 0), "#8f9ba5"), paint(box(8, 34, 8, 70, -2, 0), "#8f9ba5"), paint(box(100, 2, 4, 0, 24, 0), "#6f7c87"));
    g.add(new THREE.Mesh(merge(parts), conc));
    const gate = new THREE.Mesh(merge([paint(box(50, 24, 12, 0, -2, 0), "#c3ccd2"), paint(box(50, 1.2, 12.4, 0, 21, 0), "#7d8b96")]), conc); g.add(gate);
    g.position.set(x, y, z); g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); this.group.add(g);
    this.dam = { gate, x, y: y + 12, z, burst: 0 };
  }

  private topple(m: Mark, fromX: number, fromZ: number, delay = 0) {
    if (m.fall) return; m.fall = 1; m.t = -delay; const dx = m.x - fromX, dz = m.z - fromZ, l = Math.hypot(dx, dz) || 1; m.dx = dx / l; m.dz = dz / l;
    this.ctx.log(`${m.name} collapses`, "alert");
  }

  update(dt: number) {
    const c = this.ctx, time = U.uTime.value;
    this.beam.rotation.y += dt * 0.9; this.beaconMat.color.setRGB(1, 0.15, 0.1).multiplyScalar(0.25 + 0.75 * (Math.sin(time * 3.2) > 0.2 ? 1 : 0));
    const eta = c.flood.active && c.flood.etaFn ? c.flood.etaFn(c.flood.time) : 0;
    if (this.dam) {
      const fl = c.calamities.get("flood"), d = this.dam;
      if (fl?.running && fl.o("mode") === "dam" && fl.elapsed > 1.5 && d.burst === 0) { d.burst = 0.001; c.rig.shake = Math.max(c.rig.shake, 5); c.audio.thunder(1); c.log("The dam wall fails", "alert"); }
      if (d.burst > 0) {
        d.burst += dt; const k = Math.min(1, d.burst / 3.5); d.gate.scale.y = Math.max(0.03, 1 - k * k); d.gate.position.y = 0;
        if (d.burst < 9) for (let i = 0; i < 6; i++) c.smoke.emit({ x: d.x + (Math.random() - 0.5) * 40, y: d.y - 8 + Math.random() * 6, z: d.z + Math.random() * 40, vx: (Math.random() - 0.5) * 10, vy: 6 + Math.random() * 10, vz: 18 + Math.random() * 22, life: 3, s0: 14, s1: 60, r: 0.85, g: 0.92, b: 1, a: 0.6, drag: 0.4, buoy: 0.3 });
      } else if (!(fl?.running)) { d.gate.scale.y = 1; }
    }
    // threat checks
    this.chk -= dt;
    if (this.chk <= 0) {
      this.chk = 0.2; const q = U.uQuake.value, eq = c.calamities.get("earthquake");
      for (const m of this.marks) {
        if (m.fall || m.kind === "ship") continue;
        const dq = Math.hypot(m.x - q.x, m.z - q.y);
        if (q.w > 0.05 && q.z > 0 && dq < q.z && dq < 1500) this.topple(m, q.x, q.y, dq * 0.0004);
        else if (c.flood.depthAt(m.x, m.z) > (m.kind === "crane" ? 2.4 : 3.2)) this.topple(m, m.x, m.z - 1, 1);
        else if (eq?.running && c.stats.magnitude >= (m.kind === "lighthouse" ? 8.2 : m.kind === "tower" ? 7.6 : 7.1) && eq.elapsed > 6 + (m.x % 5)) this.topple(m, c.epicenter?.x ?? 0, c.epicenter?.z ?? 0, 0);
      }
    }
    for (const m of this.marks) {
      if (m.kind === "ship") { this.updateShip(m, dt, eta, time); continue; }
      if (m.fall === 1) {
        m.t += dt; if (m.t < 0) continue;
        m.ang = Math.min(m.maxAng, m.t * m.t * 0.7); const ax = new THREE.Vector3(m.dz, 0, -m.dx);
        m.g.quaternion.setFromAxisAngle(ax, m.ang); m.g.rotateY(0);
        if (Math.random() < dt * 14) c.smoke.emit({ x: m.x + m.dx * m.h * Math.sin(m.ang) * 0.7, y: m.baseY + m.h * Math.cos(m.ang) * 0.7, z: m.z + m.dz * m.h * Math.sin(m.ang) * 0.7, vx: m.dx * 6, vy: 2, vz: m.dz * 6, life: 5, s0: 8, s1: 36, r: 0.5, g: 0.48, b: 0.45, a: 0.5, drag: 0.5, buoy: 0.3 });
        if (m.ang >= m.maxAng) {
          m.fall = 2; this.fallen++; c.rig.shake = Math.max(c.rig.shake, 3); c.audio.thunder(0.5);
          for (let k = 0; k < 40; k++) c.smoke.emit({ x: m.x + m.dx * m.h * 0.85 + (Math.random() - 0.5) * 12, y: m.baseY + 3, z: m.z + m.dz * m.h * 0.85 + (Math.random() - 0.5) * 12, vx: (Math.random() - 0.5) * 16, vy: 3 + Math.random() * 6, vz: (Math.random() - 0.5) * 16, life: 8 + Math.random() * 5, s0: 10, s1: 60, r: 0.5, g: 0.48, b: 0.45, a: 0.6, drag: 0.4, buoy: 0.2 });
          for (let k = 0; k < 12; k++) c.debris.spawn(m.x + m.dx * m.h * 0.8, m.baseY + 4, m.z + m.dz * m.h * 0.8, (Math.random() - 0.5) * 20, 8 + Math.random() * 14, (Math.random() - 0.5) * 20, 0.5 + Math.random() * 1.2);
        }
      }
    }
  }

  private updateShip(m: Mark, dt: number, eta: number, time: number) {
    const c = this.ctx, g = m.g, rough = 0.25 + c.env.storm * 0.9 + Math.min(1, Math.abs(eta) * 0.1);
    if (eta > 1.8 && !m.aground) {                       // surge pushes ships landward until they ground out
      const k = Math.min(1, eta / 7); m.vz += (-9 * k - m.vz) * dt * 0.3; m.vx += (Math.sin(m.phase) * 2 - m.vx) * dt * 0.2;
      m.z += m.vz * dt; m.x += m.vx * dt; g.position.x = m.x; g.position.z = m.z;
      if (groundY(m.x, m.z) > -2.2) { m.aground = true; c.rig.shake = Math.max(c.rig.shake, 2); c.log("A ship runs aground", "warn"); }
    }
    const lift = m.aground ? Math.max(0, eta * 0.35) : Math.max(0, eta * 0.8);
    g.position.y = lift + Math.sin(time * 0.9 + m.phase) * 0.35 * rough;
    g.rotation.z = Math.sin(time * 0.7 + m.phase) * 0.03 * rough + (m.aground ? 0.14 : 0);
    g.rotation.x = Math.sin(time * 0.55 + m.phase * 2) * 0.02 * rough;
  }

  reset() {
    this.fallen = 0; if (this.dam) { this.dam.burst = 0; this.dam.gate.scale.y = 1; }
    for (const m of this.marks) {
      m.fall = 0; m.t = 0; m.ang = 0; m.aground = false; m.vx = m.vz = 0; m.g.quaternion.identity(); m.g.rotation.set(0, m.yaw, 0);
      if (m.kind === "ship") { const o = this.home.get(m); if (o) { m.x = o[0]; m.z = o[1]; } m.g.position.set(m.x, 0, m.z); }
    }
  }
  private home = new Map<Mark, [number, number]>();
  /** call once after construction so ships can be returned on reset */
  finalize() { for (const m of this.marks) this.home.set(m, [m.x, m.z]); }
}
