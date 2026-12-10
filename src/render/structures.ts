import * as THREE from "three";
import type { Ctx } from "../core";
import { U } from "./shared";
import { groundY, riverX } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";
import { clamp } from "../util";

const gy = (x: number, z: number) => Math.max(0, groundY(x, z));
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const dust = (c: Ctx, x: number, y: number, z: number, n: number, spread: number, a = 0.55) => {
  for (let k = 0; k < n; k++) c.smoke.emit({ x: x + (Math.random() - 0.5) * spread, y: y + Math.random() * 4, z: z + (Math.random() - 0.5) * spread, vx: (Math.random() - 0.5) * 14, vy: 2 + Math.random() * 8, vz: (Math.random() - 0.5) * 14, life: 6 + Math.random() * 6, s0: 10, s1: 50 + Math.random() * 40, r: 0.52, g: 0.5, b: 0.47, a, drag: 0.5, buoy: 0.3 });
};

/** A tall thing that can topple (or crumble) when something big hits it. Pivot is the group origin (its base). */
class Faller {
  state = 0; t = 0; dx = 0; dz = 1; ang = 0;
  constructor(readonly g: THREE.Object3D, readonly x: number, readonly z: number, readonly h: number, readonly baseY: number, readonly maxAng = 1.5, readonly name = "Structure", readonly crumble = false) {}
  hit(fx: number, fz: number, delay = 0) {
    if (this.state) return false; this.state = 1; this.t = -delay; const dx = this.x - fx, dz = this.z - fz, l = Math.hypot(dx, dz) || 1; this.dx = dx / l; this.dz = dz / l; return true;
  }
  update(dt: number, c: Ctx) {
    if (this.state !== 1) return; this.t += dt; if (this.t < 0) return;
    if (this.crumble) {
      const e = Math.min(1, this.t / 3.2); this.g.scale.y = 1 - 0.8 * e * e; this.g.position.x = this.x + Math.sin(this.t * 30) * 0.4 * (1 - e); dust(c, this.x, this.baseY + this.h * (1 - e * 0.8), this.z, 2, 10, 0.5);
      if (e >= 1) { this.state = 2; c.rig.shake = Math.max(c.rig.shake, 2.5); c.audio.crash(0.8); dust(c, this.x, this.baseY + 4, this.z, 26, 24); c.log(`${this.name} collapses`, "alert"); }
      return;
    }
    this.ang = Math.min(this.maxAng, this.t * this.t * 0.7); this.g.quaternion.setFromAxisAngle(new THREE.Vector3(this.dz, 0, -this.dx), this.ang);
    if (Math.random() < dt * 10) dust(c, this.x + this.dx * this.h * Math.sin(this.ang) * 0.7, this.baseY + this.h * Math.cos(this.ang) * 0.7, this.z + this.dz * this.h * Math.sin(this.ang) * 0.7, 1, 4, 0.45);
    if (this.ang >= this.maxAng) { this.state = 2; c.rig.shake = Math.max(c.rig.shake, 2.2); c.audio.crash(0.6); dust(c, this.x + this.dx * this.h * 0.8, this.baseY + 2, this.z + this.dz * this.h * 0.8, 24, 18); c.log(`${this.name} falls`, "alert"); }
  }
  reset() { this.state = 0; this.t = 0; this.ang = 0; this.g.quaternion.identity(); this.g.scale.set(1, 1, 1); this.g.position.x = this.x; }
}

const quakeNear = (x: number, z: number, maxD: number) => { const q = U.uQuake.value, d = Math.hypot(x - q.x, z - q.y); return q.w > 0.05 && q.z > 0 && d < q.z && d < maxD ? d : -1; };

// ------------------------------------------------------------------ stadium
class Stadium {
  readonly g = new THREE.Group(); readonly masts: Faller[] = []; private roof: THREE.Mesh; private roofT = 0; private hitRoof = false; private lamps: THREE.MeshBasicMaterial;
  constructor(private c: Ctx, readonly x: number, readonly z: number, parent: THREE.Group) {
    const A = 32, B = 38, y = gy(x, z); this.g.position.set(x, y, z);
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe3e8ec, roughness: 0.7, side: THREE.DoubleSide });
    const wg = new THREE.CylinderGeometry(1, 1, 17, 56, 4, true), wp = wg.attributes.position, wc = new Float32Array(wp.count * 3);
    for (let i = 0; i < wp.count; i++) { const row = Math.round(((wp.getY(i) + 8.5) / 17) * 4), rib = Math.floor(((Math.atan2(wp.getZ(i), wp.getX(i)) + Math.PI) / (Math.PI * 2)) * 56) & 1, col = new THREE.Color(row === 1 || row === 2 ? (rib ? "#3f5566" : "#4f6678") : row === 0 ? "#b9c2c9" : "#e6ebef"); wc[i * 3] = col.r; wc[i * 3 + 1] = col.g; wc[i * 3 + 2] = col.b; }
    wg.setAttribute("color", new THREE.BufferAttribute(wc, 3));
    const wall = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2, side: THREE.DoubleSide })); wall.scale.set(A, 1, B); wall.position.y = 8.5; void wallMat;
    // seating bowl with banded colours
    const bowl = new THREE.CylinderGeometry(0.97, 0.56, 13, 56, 5, true); const pos = bowl.attributes.position, col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) { const a = Math.atan2(pos.getZ(i), pos.getX(i)), band = Math.floor(((a + Math.PI) / (Math.PI * 2)) * 14), row = Math.floor((pos.getY(i) + 6.5) / 2.6), c = new THREE.Color(((band + row) & 1) ? "#2f6fb3" : "#e8eef2"); if (row === 0) c.set("#2b323a"); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
    bowl.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const stands = new THREE.Mesh(bowl, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide })); stands.scale.set(A, 1, B); stands.position.y = 8.6;
    // pitch with markings
    const cv = document.createElement("canvas"); cv.width = 256; cv.height = 384; const cx = cv.getContext("2d")!;
    for (let i = 0; i < 12; i++) { cx.fillStyle = i & 1 ? "#3f8a3c" : "#46963f"; cx.fillRect(0, (i * 384) / 12, 256, 32); }
    cx.strokeStyle = "rgba(255,255,255,.85)"; cx.lineWidth = 3; cx.strokeRect(20, 20, 216, 344); cx.beginPath(); cx.moveTo(20, 192); cx.lineTo(236, 192); cx.stroke(); cx.beginPath(); cx.arc(128, 192, 34, 0, 6.283); cx.stroke(); cx.strokeRect(80, 20, 96, 50); cx.strokeRect(80, 314, 96, 50);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(A * 1.15, B * 1.15).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 })); pitch.position.y = 2.2;
    // roof ring + rim
    this.roof = new THREE.Mesh(new THREE.RingGeometry(0.64, 1.05, 56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xcfd6dc, roughness: 0.75, side: THREE.DoubleSide })); this.roof.scale.set(A, 1, B); this.roof.position.y = 18.5;
    const rim = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.012, 6, 56).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x6f7c87 })); rim.scale.set(A, 1, B); rim.position.y = 18.5; this.roof.add(rim); rim.scale.set(1, 1, 1);
    this.g.add(wall, stands, pitch, this.roof);
    this.g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    parent.add(this.g);
    // floodlight masts
    this.lamps = new THREE.MeshBasicMaterial({ color: 0xfff1c4 });
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const mx = x + sx * A * 0.92, mz = z + sz * B * 0.88, my = gy(mx, mz), m = new THREE.Group(); m.position.set(mx, my, mz);
      m.add(new THREE.Mesh(merge([paint(box(0.9, 36, 0.9, 0, 0, 0), "#aab4bc"), paint(box(0.9, 0.9, 0.9, 0, 36, 0), "#aab4bc")]), vcMat()));
      const panel = new THREE.Mesh(new THREE.BoxGeometry(6, 3, 0.7), this.lamps); panel.position.set(0, 37, 0); panel.lookAt(x, 30, z); m.add(panel);
      m.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; });
      parent.add(m); this.masts.push(new Faller(m, mx, mz, 38, my, 1.5, "Stadium floodlight"));
    }
  }
  collapseRoof() { this.hitRoof = true; }
  update(dt: number) {
    for (const m of this.masts) m.update(dt, this.c);
    if (this.hitRoof && this.roofT < 1) { this.roofT = Math.min(1, this.roofT + dt / 3); const e = this.roofT * this.roofT; this.roof.position.y = 18.5 - e * 13; this.roof.rotation.x = e * 0.2; this.roof.rotation.z = e * -0.12; if (Math.random() < dt * 8) dust(this.c, this.x, 12, this.z, 3, 50, 0.4); }
    const q = quakeNear(this.x, this.z, 1100);
    if (q >= 0) { for (const m of this.masts) m.hit(U.uQuake.value.x, U.uQuake.value.y, q * 0.0004 + Math.random() * 0.4); if (q < 520) this.hitRoof = true; }
    const eq = this.c.calamities.get("earthquake");
    if (eq?.running && this.c.stats.magnitude >= 7.2 && eq.elapsed > 6) { for (const m of this.masts) m.hit(this.c.epicenter?.x ?? 0, this.c.epicenter?.z ?? 0, Math.random()); if (this.c.stats.magnitude >= 7.8) this.hitRoof = true; }
  }
  reset() { for (const m of this.masts) m.reset(); this.hitRoof = false; this.roofT = 0; this.roof.position.y = 18.5; this.roof.rotation.set(0, 0, 0); }
}

// ------------------------------------------------------------------ power plant
class PowerPlant {
  readonly towers: Faller[] = []; stack: Faller; tripped = false; private t = 0; private flash = 0; private lampMat: THREE.MeshBasicMaterial; private tops: [number, number, number][] = [];
  constructor(private c: Ctx, readonly x: number, readonly z: number, parent: THREE.Group) {
    const y = gy(x, z), g = new THREE.Group(); g.position.set(x, y, z);
    const hall = merge([paint(box(60, 19, 20, 0, 0, 18), "#9aa6b0"), paint(box(62, 1.2, 22, 0, 19, 18), "#5f6c77"), paint(box(14, 32, 14, -24, 0, 18), "#8794a0"), paint(box(10, 8, 10, 22, 19, 18), "#b8c2ca"), paint(box(24, 6, 10, -30, 0, 38), "#7d8a95")]);
    // transformer yard
    const yard: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 5; i++) { yard.push(paint(box(5, 5, 4, -36 + i * 8, 0, -34), "#6c7882"), paint(box(0.5, 9, 0.5, -36 + i * 8, 5, -34), "#2c353d")); }
    yard.push(paint(box(46, 0.5, 0.5, -20, 13, -34), "#2c353d"));
    g.add(new THREE.Mesh(merge([hall, ...yard]), vcMat()));
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xff2a1a }); const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), this.lampMat); lamp.position.set(0, 91, -2); g.add(lamp);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } }); parent.add(g);
    // hyperbolic cooling towers
    const prof = [[13.4, 0], [12.2, 8], [10.6, 18], [9.2, 30], [8.5, 38], [8.7, 45], [9.5, 52], [10.2, 56]].map(([r, h]) => new THREE.Vector2(r, h));
    const tmat = new THREE.MeshStandardMaterial({ color: 0xd2d7db, roughness: 0.9, side: THREE.DoubleSide });
    for (const sx of [-24, 22]) {
      const tg = new THREE.Group(), mx = x + sx, mz = z - 6, my = gy(mx, mz); tg.position.set(mx, my, mz);
      const m = new THREE.Mesh(new THREE.LatheGeometry(prof, 32), tmat); m.castShadow = m.receiveShadow = true; tg.add(m); parent.add(tg);
      this.towers.push(new Faller(tg, mx, mz, 56, my, 0, "Cooling tower", true)); this.tops.push([mx, my + 56, mz]);
    }
    // chimney with red bands
    const sg = new THREE.Group(), sx = x + 44, sz = z + 30, sy = gy(sx, sz); sg.position.set(sx, sy, sz);
    const bands: THREE.BufferGeometry[] = []; for (let k = 0; k < 6; k++) bands.push(paint(new THREE.CylinderGeometry(2 - k * 0.12, 2.2 - k * 0.12, 15, 14).translate(0, 7.5 + k * 15, 0), k & 1 ? "#c9363a" : "#eef1f3"));
    const sm = new THREE.Mesh(merge(bands), vcMat()); sm.castShadow = true; sg.add(sm); parent.add(sg); this.stack = new Faller(sg, sx, sz, 90, sy, 1.5, "Power station chimney");
    this.stackTop = [sx, sy + 90, sz];
  }
  private stackTop: [number, number, number] = [0, 0, 0];
  trip(why: string) {
    if (this.tripped) return; this.tripped = true; const c = this.c;
    c.banner("POWER STATION TRIPPED", 3000); c.log(`Power station offline (${why})`, "alert");
    c.audio.crash(0.9); c.rig.shake = Math.max(c.rig.shake, 1.5); this.flash = 1;
    for (let k = 0; k < 24; k++) c.fire.emit({ x: this.x + rnd(-30, 0), y: gy(this.x, this.z - 34) + rnd(2, 10), z: this.z - 34 + rnd(-4, 4), vx: rnd(-8, 8), vy: rnd(8, 26), vz: rnd(-8, 8), life: rnd(0.9, 1.8), s0: 12, s1: 4, r: 1, g: rnd(0.5, 0.85), b: 0.2, a: 0.95, drag: 0.5, buoy: 3 });
    for (const id of c.fires.near(this.x, this.z - 30, 70).slice(0, 2)) c.fires.ignite(id);
    c.sys.grid?.trigger(this.x, this.z, 2400, 230, "power station");
  }
  update(dt: number) {
    const c = this.c; this.t += dt; for (const m of this.towers) m.update(dt, c); this.stack.update(dt, c);
    this.lampMat.color.setRGB(1, 0.15, 0.1).multiplyScalar(0.25 + 0.75 * (Math.sin(U.uTime.value * 3.2) > 0.2 ? 1 : 0));
    if (this.flash > 0) this.flash = Math.max(0, this.flash - dt * 0.4);
    // steam plumes
    if (!this.tripped) for (let i = 0; i < this.tops.length; i++) { if (this.towers[i].state) continue; if (Math.random() < dt * 5) { const [px, py, pz] = this.tops[i]; c.smoke.emit({ x: px + rnd(-4, 4), y: py, z: pz + rnd(-4, 4), vx: U.uWind.value * 0.5 + rnd(-0.5, 0.5), vy: rnd(7, 11), vz: rnd(-0.5, 0.5), life: rnd(8, 12), s0: 14, s1: 70, r: 0.96, g: 0.97, b: 0.98, a: 0.32, drag: 0.25, buoy: 1.8 }); } }
    // trip conditions
    if (!this.tripped) {
      const q = quakeNear(this.x, this.z, 1500), eq = c.calamities.get("earthquake"), cy = c.calamities.get("cyber");
      if (q >= 0) this.trip("blast wave");
      else if (c.flood.depthAt(this.x, this.z) > 1.4) this.trip("flooding");
      else if (eq?.running && c.stats.magnitude >= 6.9 && eq.elapsed > 4) this.trip("earthquake");
      else if (cy?.running && cy.elapsed > 3) this.trip("cyber intrusion");
    }
    const q2 = quakeNear(this.x, this.z, 900);
    if (q2 >= 0) { for (const t of this.towers) t.hit(U.uQuake.value.x, U.uQuake.value.y, q2 * 0.0004 + Math.random() * 0.8); this.stack.hit(U.uQuake.value.x, U.uQuake.value.y, q2 * 0.0004); }
    const eq = c.calamities.get("earthquake"); if (eq?.running && c.stats.magnitude >= 7.7 && eq.elapsed > 7) { for (const t of this.towers) t.hit(c.epicenter?.x ?? 0, c.epicenter?.z ?? 0, Math.random() * 2); this.stack.hit(c.epicenter?.x ?? 0, c.epicenter?.z ?? 0, 1); }
  }
  reset() { this.tripped = false; for (const t of this.towers) t.reset(); this.stack.reset(); }
}

// ------------------------------------------------------------------ suspension bridge
interface Seg { m: THREE.Mesh; x0: number; y0: number; sway: number; fall: boolean; delay: number; vy: number; wx: number; wz: number; gone: boolean; k: number }
class SuspensionBridge {
  readonly g = new THREE.Group(); segs: Seg[] = []; stress = 0; snapped = false; forced = 0; private t = 0; private splash = 0;
  readonly cx: number; readonly z: number; readonly Y = 14; readonly S = 46; readonly R = 62;
  constructor(private c: Ctx, parent: THREE.Group, z: number) {
    this.z = z; this.cx = riverX(z) + 4; const { cx, Y, S, R } = this; const orange = "#c8452d";
    this.g.position.set(cx, 0, z);
    const deckMat = vcMat(), stat: THREE.BufferGeometry[] = [];
    const yAt = (x: number) => { const a = Math.abs(x); if (a <= S) return Y; const yEnd = gy(cx + Math.sign(x) * (S + R), z) + 0.6; return Y + (yEnd - Y) * ((a - S) / R); };
    // deck segments
    const SEG = 8, n = Math.round(((S + R) * 2) / SEG);
    for (let i = 0; i < n; i++) {
      const x = -(S + R) + SEG * (i + 0.5), y = yAt(x), slope = Math.atan2(yAt(x + 4) - yAt(x - 4), 8);
      const parts = [paint(box(SEG, 0.9, 11.2, 0, -0.9, 0), "#3a4148"), paint(box(SEG, 1.0, 0.5, 0, -0.1, 5.5), "#9aa6b0"), paint(box(SEG, 1.0, 0.5, 0, -0.1, -5.5), "#9aa6b0")];
      if (i & 1) parts.push(paint(box(3, 0.05, 0.3, 0, 0.0, 0), "#e8d36a"));
      const m = new THREE.Mesh(merge(parts), deckMat); m.position.set(x, y, 0); m.rotation.z = slope; m.castShadow = m.receiveShadow = true;
      const inMain = Math.abs(x) < S;
      if (inMain) for (const sz of [-6.3, 6.3]) { const t = Math.abs(x) / S, cableY = (Y + 6) + (Y + 36 - (Y + 6)) * t * t, h = cableY - y; const hg = new THREE.Mesh(new THREE.BoxGeometry(0.18, h, 0.18), new THREE.MeshStandardMaterial({ color: 0x9a3a28 })); hg.position.set(0, h / 2 - 0.1, sz); m.add(hg); }
      this.g.add(m); this.segs.push({ m, x0: x, y0: y, sway: 0, fall: false, delay: 0, vy: 0, wx: 0, wz: 0, gone: false, k: inMain ? 1 : 0 });
    }
    // piers under the approaches, towers, cables
    for (const sgn of [-1, 1]) for (let a = S + 8; a < S + R; a += 14) { const x = sgn * a, y = yAt(x), base = gy(cx + x, z) - 1; if (y - base > 1.5) stat.push(paint(box(5, y - base - 1, 8, x, base, 0), "#aab4bc")); }
    for (const sgn of [-1, 1]) {
      const tx = sgn * S;
      for (const sz of [-6.3, 6.3]) stat.push(paint(box(2.8, Y + 36 + 4, 2.8, tx, -4, sz), orange));
      stat.push(paint(box(3, 2.2, 15.4, tx, Y + 18, 0), orange), paint(box(3, 2.6, 15.4, tx, Y + 34, 0), orange), paint(box(4.2, 1.5, 17, tx, -3.5, 0), "#8f9ba5"));
    }
    this.g.add(new THREE.Mesh(merge(stat), vcMat()));
    const cm = new THREE.MeshStandardMaterial({ color: 0xb23c26, roughness: 0.5, metalness: 0.4 });
    for (const sz of [-6.3, 6.3]) {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 10; k++) { const t = k / 10, x = -(S + R) + t * R; pts.push(new THREE.Vector3(x, yAt(x) + 2 + (Y + 36 - yAt(x) - 2) * t * t * 0.4 + (Y + 36 - yAt(x) - 2) * t * 0.6, sz)); }
      for (let k = 1; k <= 24; k++) { const x = -S + (k / 24) * 2 * S, t = Math.abs(x) / S; pts.push(new THREE.Vector3(x, Y + 6 + 30 * t * t, sz)); }
      for (let k = 0; k <= 10; k++) { const t = k / 10, x = S + t * R; pts.push(new THREE.Vector3(x, yAt(x) + 2 + (Y + 36 - yAt(x) - 2) * (1 - t) * (1 - t) * 0.4 + (Y + 36 - yAt(x) - 2) * (1 - t) * 0.6, sz)); }
      const cur = new THREE.CatmullRomCurve3(pts, false, "centripetal"); const tube = new THREE.Mesh(new THREE.TubeGeometry(cur, 120, 0.5, 6), cm); tube.castShadow = true; this.g.add(tube);
    }
    parent.add(this.g);
  }
  get excitation() {
    const c = this.c, tor = c.calamities.get("tornado") as unknown as { running: boolean; pos: { x: number; z: number } } | undefined; let e = c.env.storm * 0.55;
    if (tor?.running) e = Math.max(e, clamp(1.2 - Math.hypot(tor.pos.x - this.cx, tor.pos.z - this.z) / 900, 0, 1));
    const q = U.uQuake.value; if (q.w > 0.05) e = Math.max(e, clamp(q.w * 1.5 * (1 - Math.hypot(q.x - this.cx, q.y - this.z) / 2500), 0, 1));
    return Math.max(e, this.forced);
  }
  fail(resonance = true) { this.forced = resonance ? 0.01 : 2; this.resonance = resonance; }
  resonance = true;
  snap() {
    if (this.snapped) return; this.snapped = true; const c = this.c;
    c.rig.shake = Math.max(c.rig.shake, 4); c.audio.crash(1.2); c.banner("BRIDGE COLLAPSE", 3000); c.log("The suspension bridge snaps", "alert");
    for (const s of this.segs) if (s.k) { s.fall = true; s.delay = Math.abs(s.x0) * 0.04 + Math.random() * 0.4; s.vy = 0; s.wx = rnd(-0.6, 0.6); s.wz = rnd(-0.3, 0.3); }
  }
  update(dt: number) {
    const c = this.c; this.t += dt; const E = this.excitation, A = 0.04 + 5.5 * E * E;
    if (this.resonance && this.forced > 0 && !this.snapped) { this.forced = Math.min(1.25, this.forced + dt * 0.1); }
    if (!this.snapped) { this.stress = clamp(this.stress + dt * (E > 0.6 ? (E - 0.6) * 0.3 : -0.015), 0, 1.2); if (this.stress >= 1 || (this.forced >= 1.2 && this.resonance) || this.forced > 1.5) this.snap(); }
    for (const s of this.segs) {
      const m = s.m;
      if (!s.fall) { const shape = s.k ? Math.cos((Math.PI / 2) * (s.x0 / this.S)) : 0.15; m.position.z = Math.sin(this.t * 1.6 + s.x0 * 0.07) * A * shape; m.position.y = s.y0 + Math.sin(this.t * 2.3 + s.x0 * 0.11) * A * 0.35 * shape; m.rotation.x = Math.sin(this.t * 1.6 + s.x0 * 0.07 + 1.2) * A * 0.025 * shape; }
      else if (!s.gone) {
        s.delay -= dt; if (s.delay > 0) continue; s.vy -= 20 * dt; m.position.y += s.vy * dt; m.rotation.x += s.wx * dt; m.rotation.z += s.wz * dt;
        if (m.position.y < 0.4) { dust(c, this.cx + s.x0, 1, this.z, 0, 0); for (let k = 0; k < 14; k++) c.smoke.emit({ x: this.cx + s.x0 + rnd(-6, 6), y: 1, z: this.z + rnd(-6, 6), vx: rnd(-9, 9), vy: rnd(8, 22), vz: rnd(-9, 9), life: 2.4, s0: 8, s1: 36, r: 0.9, g: 0.96, b: 1, a: 0.6, drag: 0.5, buoy: 0.1 }); s.gone = true; m.visible = false; this.splash++; if (this.splash % 4 === 0) { c.rig.shake = Math.max(c.rig.shake, 1.2); c.audio.crash(0.5); } }
      }
    }
  }
  reset() { this.snapped = false; this.stress = 0; this.forced = 0; this.splash = 0; for (const s of this.segs) { s.fall = false; s.gone = false; s.vy = 0; s.m.visible = true; s.m.position.set(s.x0, s.y0, 0); s.m.rotation.set(0, 0, Math.atan2(0, 1)); } this.fixRot(); }
  private fixRot() { const { S, R, Y } = this, cx = this.cx, z = this.z; const yAt = (x: number) => { const a = Math.abs(x); if (a <= S) return Y; const yEnd = gy(cx + Math.sign(x) * (S + R), z) + 0.6; return Y + (yEnd - Y) * ((a - S) / R); }; for (const s of this.segs) s.m.rotation.z = Math.atan2(yAt(s.x0 + 4) - yAt(s.x0 - 4), 8); }
}

// ------------------------------------------------------------------ airport
const lg = (_x: number, _z: number) => 0;
/** Regional airport on a levelled platform east of downtown: runway, taxiways, terminal with jet bridges, tower, hangars, fuel farm, car park and a looping flight schedule. */
class Airport {
  private planes: { g: THREE.Group; u: number; speed: number; yaw: number; bank: number }[] = [];
  private curve: THREE.CatmullRomCurve3; private len = 1; private spd: [number, number][] = [];
  readonly x = -800; readonly z = -440; readonly S = 0.78; private sock: THREE.Object3D; private blink: THREE.MeshBasicMaterial; private t = 0;
  constructor(parent: THREE.Group) {
    const g = new THREE.Group(); let top = -1e9; for (let ax = -330; ax <= 330; ax += 22) for (let az = -95; az <= 95; az += 19) top = Math.max(top, gy(this.x + ax * this.S, this.z + az * this.S));
    const Y0 = top + 0.35 * this.S; g.position.set(this.x, Y0, this.z); g.scale.setScalar(this.S); g.rotation.y = Math.PI; parent.add(g); // terminal side faces the city (south)
    const RZ = 60, TZ = 30;
    const rwy = (L: number, W: number) => { const cv = document.createElement("canvas"); cv.width = 2048; cv.height = Math.round((2048 * W) / L); const c = cv.getContext("2d")!; c.fillStyle = "#3a3f45"; c.fillRect(0, 0, 2048, cv.height);
      for (let i = 0; i < 1400; i++) { c.fillStyle = `rgba(${90 + Math.random() * 40},${90 + Math.random() * 40},${95 + Math.random() * 40},.07)`; c.fillRect(Math.random() * 2048, Math.random() * cv.height, 30 + Math.random() * 90, 2); }
      c.fillStyle = "#eef1f3"; for (let x = 170; x < 1880; x += 80) c.fillRect(x, cv.height / 2 - 3, 44, 6); c.fillRect(0, 6, 2048, 4); c.fillRect(0, cv.height - 10, 2048, 4);
      for (const x of [20, 2048 - 110]) for (let k = 0; k < 7; k++) c.fillRect(x, 16 + k * ((cv.height - 40) / 7), 90, 7);
      c.font = `bold ${Math.round(cv.height * 0.42)}px sans-serif`; c.save(); c.translate(150, cv.height / 2); c.rotate(Math.PI / 2); c.fillText("09", -cv.height * 0.2, 0); c.restore(); c.save(); c.translate(1898, cv.height / 2); c.rotate(-Math.PI / 2); c.fillText("27", -cv.height * 0.2, 0); c.restore();
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
    const flat = (w: number, d: number, x: number, z: number, y: number, mat: THREE.Material) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat); m.position.set(x, y, z); m.receiveShadow = true; g.add(m); return m; };
    const asph = new THREE.MeshStandardMaterial({ color: 0x4a5057, roughness: 0.95 });
    g.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(668, 5, 190).translate(0, -2.6, 0), new THREE.MeshStandardMaterial({ color: 0x86b062, roughness: 1 })), { receiveShadow: true }));
    g.add(Object.assign(new THREE.Mesh(new THREE.BoxGeometry(672, 1.4, 194).translate(0, -1.2, 0), new THREE.MeshStandardMaterial({ color: 0x8e949a, roughness: 0.9 })), { receiveShadow: true }));
    flat(540, 40, 0, RZ, 0.06, new THREE.MeshStandardMaterial({ map: rwy(540, 40), roughness: 0.9 }));
    flat(560, 12, 0, TZ, 0.05, asph); for (const cx of [-250, -125, 0, 125, 250]) flat(14, RZ - TZ - 10, cx, (RZ + TZ) / 2, 0.05, asph);
    flat(280, 40, 0, 8, 0.04, new THREE.MeshStandardMaterial({ color: 0x5b626c, roughness: 0.95 })); flat(150, 34, 0, -72, 0.04, asph); flat(14, 40, 0, -85, 0.04, asph);
    const termG = [paint(box(130, 10, 24, 0, 0, -18), "#dfe5ea"), paint(box(132, 1.2, 26, 0, 10, -18), "#56636e"), paint(box(131, 4.5, 0.6, 0, 3, -5.7), "#5a8db0"), paint(box(50, 13, 20, 0, 0, -20), "#c3ccd3"), paint(box(52, 1, 22, 0, 13, -20), "#3e4a55"), paint(box(120, 0.5, 5, 0, 6.2, -3), "#cfd6dc")];
    for (const bx of [-48, -16, 16, 48]) { termG.push(paint(box(3.4, 3.2, 13, bx, 3, -5), "#cfd6dc"), paint(box(3.8, 0.5, 13.4, bx, 6.1, -5), "#59646d"), paint(box(0.7, 4, 0.7, bx, 0, 7), "#7c858d")); }
    for (const bx of [-50, 50]) termG.push(paint(box(14, 6, 14, bx, 0, -45), "#aab4bc"));
    g.add(Object.assign(new THREE.Mesh(merge(termG), vcMat()), { castShadow: true }));
    const tw = merge([paint(new THREE.CylinderGeometry(3, 3.8, 36, 14).translate(0, 18, 0), "#e8edf0"), paint(new THREE.CylinderGeometry(6.4, 4.2, 6, 14).translate(0, 39, 0), "#3a4b57"), paint(new THREE.CylinderGeometry(6.9, 6.9, 1, 14).translate(0, 42.5, 0), "#cfd6dc"), paint(new THREE.CylinderGeometry(0.2, 0.2, 7).translate(0, 46, 0), "#c9d0d6")]);
    const twm = new THREE.Mesh(tw, vcMat()); twm.position.set(88, 0, -38); g.add(twm);
    this.blink = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false }); const bm = new THREE.Mesh(new THREE.SphereGeometry(1.1, 8, 6), this.blink); bm.position.set(88, 49.7, -38); g.add(bm);
    const hg: THREE.BufferGeometry[] = []; for (const hx of [-205, -150]) hg.push(paint(box(44, 12, 30, hx, 0, -52), "#b3bcc4"), paint(box(30, 9, 0.5, hx, 0, -36.8), "#2e3943"), paint(box(46, 1.4, 32, hx, 12, -52), "#8d98a2"));
    for (let k = 0; k < 3; k++) hg.push(paint(new THREE.CylinderGeometry(6.5, 6.5, 9, 16).translate(205 + (k % 2) * 15, 4.5, -52 + Math.floor(k / 2) * 15), "#eef1f3"), paint(new THREE.CylinderGeometry(6.7, 6.7, 0.6, 16).translate(205 + (k % 2) * 15, 9.2, -52 + Math.floor(k / 2) * 15), "#c9473f"));
    hg.push(paint(box(18, 5, 12, 150, 0, -52), "#c9473f"), paint(box(18.4, 1.2, 12.4, 150, 5, -52), "#f2f4f5"), paint(box(10, 3, 0.5, 150, 0, -45.8), "#2e3943"));
    g.add(Object.assign(new THREE.Mesh(merge(hg.map((q) => (q.index ? q.toNonIndexed() : q))), vcMat()), { castShadow: true }));
    const cg = merge([paint(box(4.4, 1.1, 1.9, 0, 0.3, 0), "#ffffff"), paint(box(2.3, 0.9, 1.7, -0.2, 1.4, 0), "#1f2a33")]), cars: THREE.Matrix4[] = [], m4 = new THREE.Matrix4();
    for (const rz of [-82, -64]) for (let k = 0; k < 40; k++) if (Math.random() < 0.7) cars.push(new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(-66 + k * 3.35, 0.06, rz));
    const im = new THREE.InstancedMesh(cg, vcMat(), cars.length), pal = ["#c9473f", "#3a8fd0", "#e9edf0", "#2f353b", "#58b45d", "#f0b429", "#8a939b"], col = new THREE.Color(); cars.forEach((m, i) => { im.setMatrixAt(i, m); im.setColorAt(i, col.set(pal[i % pal.length])); }); im.castShadow = true; g.add(im);
    const lm = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), bl = new THREE.MeshBasicMaterial({ color: 0x4da3ff, toneMapped: false }), L1 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.35, 6, 4), lm, 80), L2 = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 6, 4), bl, 70); let a = 0, b = 0;
    for (let x = -265; x <= 265; x += 15) for (const dz of [-21.5, 21.5]) L1.setMatrixAt(a++, m4.makeTranslation(x, 0.4, RZ + dz));
    for (let x = -275; x <= 275; x += 20) for (const dz of [-7.5, 7.5]) L2.setMatrixAt(b++, m4.makeTranslation(x, 0.3, TZ + dz)); L1.count = a; L2.count = b; g.add(L1, L2);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.2, 7), new THREE.MeshStandardMaterial({ color: 0xd8dde1 })); pole.position.set(-298, 3.5, 88); g.add(pole);
    this.sock = new THREE.Mesh(new THREE.ConeGeometry(0.9, 4, 8, 1, true).rotateZ(-Math.PI / 2).translate(2, 0, 0), new THREE.MeshStandardMaterial({ color: 0xf2661f, side: THREE.DoubleSide })); this.sock.position.set(-298, 7, 88); g.add(this.sock);
    // ---- integration with the city: public road from the z=59 avenue, service ring road, gate, hedges, spur to the metro
    const sw = new THREE.MeshStandardMaterial({ color: 0xb4b9bd, roughness: 0.9 }), road = (x0: number, z0: number, x1: number, z1: number, w: number) => { const len = Math.hypot(x1 - x0, z1 - z0), m = new THREE.Group(); const a = new THREE.Mesh(new THREE.PlaneGeometry(len, w + 4).rotateX(-Math.PI / 2), sw); const b = new THREE.Mesh(new THREE.PlaneGeometry(len, w).rotateX(-Math.PI / 2), asph); b.position.y = 0.01; const c = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.25).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xf0d34a })); c.position.y = 0.02; m.add(a, b, c); m.position.set((x0 + x1) / 2, 0.07, (z0 + z1) / 2); m.rotation.y = -Math.atan2(z1 - z0, x1 - x0); m.traverse((o) => ((o as THREE.Mesh).receiveShadow = true)); g.add(m); };
    // access avenue from the car park south to the main east-west avenue (world z = -341), with lamps
    road(0, -86, 0, -114, 14);
    for (let zz = -92; zz > -112; zz -= 9) for (const lx of [-9, 9]) { const l = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 7, 6), new THREE.MeshStandardMaterial({ color: 0x2c343b })); l.position.set(lx, 3.5, zz); g.add(l); const h = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff3c8, toneMapped: false })); h.position.set(lx, 7.1, zz); g.add(h); }
    const hedge = (x: number, z: number, w: number, d: number) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.5, d), new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 1 })); m.position.set(x, 0.75, z); m.castShadow = true; g.add(m); };
    hedge(-170, -92, 320, 2.4); hedge(170, -92, 320, 2.4); hedge(0, 93, 664, 2.4); hedge(331, 0, 2.4, 186); hedge(-331, 0, 2.4, 186);
    const pg = Airport.planeGeo(), pm = vcMat();
    for (const px of [-48, -16, 16]) { const p = new THREE.Mesh(pg, pm); p.castShadow = true; p.position.set(px, 0.12, 16); p.rotation.y = Math.PI / 2; g.add(p); }
    const pts: [number, number, number, number][] = [
      [-60, 0, 20, 8], [-120, 0, TZ, 12], [-250, 0, TZ, 12], [-250, 0, 48, 8], [-262, 0, RZ, 8], [-200, 0, RZ, 26], [-60, 0, RZ, 62], [100, 0, RZ, 84], [250, 6, RZ, 92], [380, 50, RZ - 10, 94], [520, 110, RZ - 90, 94], [560, 170, -190, 94], [420, 190, -380, 92],
      [120, 190, -470, 92], [-260, 170, -420, 90], [-500, 130, -250, 86], [-560, 80, -60, 80], [-470, 45, RZ - 4, 70], [-340, 12, RZ, 54], [-260, 0, RZ, 38], [-120, 0, RZ, 20], [60, 0, RZ, 12], [230, 0, RZ - 8, 9], [262, 0, 44, 8], [250, 0, TZ, 10], [130, 0, TZ, 12], [40, 0, 18, 8]];
    this.curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => new THREE.Vector3(x, y === 0 ? 0.15 : y, z)), true, "centripetal", 0.5); this.len = this.curve.getLength();
    let cum = 0, prev = pts[0]; const wp: number[] = [0]; for (let i = 1; i <= pts.length; i++) { const p = pts[i % pts.length]; cum += Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]); wp.push(cum); prev = p; }
    this.spd = pts.map((p, i) => [wp[i] / cum, p[3]] as [number, number]); this.spd.push([1, pts[0][3]]);
    for (let i = 0; i < 2; i++) { const p = new THREE.Group(); p.add(new THREE.Mesh(pg, pm)); p.traverse((o) => { if ((o as THREE.Mesh).isMesh) o.castShadow = true; }); g.add(p); this.planes.push({ g: p, u: i * 0.5, speed: 8, yaw: 0, bank: 0 }); }
  }
  static planeGeo() {
    const p: THREE.BufferGeometry[] = [], W = "#f3f6f8", T = "#2f6fb3";
    p.push(paint(new THREE.CylinderGeometry(2.1, 2.1, 30, 14).rotateZ(Math.PI / 2).translate(0, 4.4, 0), W), paint(new THREE.ConeGeometry(2.1, 6, 14).rotateZ(-Math.PI / 2).translate(18, 4.4, 0), "#d3dae0"), paint(new THREE.ConeGeometry(2.1, 8, 14).rotateZ(Math.PI / 2).translate(-19, 4.9, 0), W));
    p.push(paint(box(7, 0.5, 34, 1, 3.6, -17).rotateY(0), "#dfe6ea"), paint(new THREE.BoxGeometry(6, 0.4, 34).translate(0, 3.6, 0), "#dfe6ea"), paint(new THREE.BoxGeometry(3.6, 0.35, 12).translate(-15, 5.2, 0), "#dfe6ea"), paint(new THREE.BoxGeometry(5, 7, 0.4).translate(-15, 8.4, 0), T), paint(new THREE.CylinderGeometry(1.1, 1.1, 4, 10).rotateZ(Math.PI / 2).translate(2, 2.6, 8), "#8a959e"), paint(new THREE.CylinderGeometry(1.1, 1.1, 4, 10).rotateZ(Math.PI / 2).translate(2, 2.6, -8), "#8a959e"), paint(new THREE.BoxGeometry(30, 0.6, 2.25).translate(0, 4.4, 0), T));
    p.splice(3, 1); return merge(p);
  }
  update(dt: number) {
    this.t += dt; this.blink.color.setRGB(this.t % 1.6 < 0.8 ? 3 : 0.3, 0.1, 0.08); this.sock.rotation.y = 0.6 + Math.sin(this.t * 0.7) * 0.25;
    for (const pl of this.planes) {
      let v = pl.speed; for (let i = 0; i < this.spd.length - 1; i++) { const a = this.spd[i], b = this.spd[i + 1]; if (pl.u >= a[0] && pl.u <= b[0]) { v = a[1] + (b[1] - a[1]) * ((pl.u - a[0]) / Math.max(1e-6, b[0] - a[0])); break; } }
      pl.speed += (v - pl.speed) * Math.min(1, dt * 1.5); pl.u = (((pl.u + (pl.speed * Math.max(0, dt)) / this.len) % 1) + 1) % 1;
      const p = this.curve.getPointAt(pl.u), t = this.curve.getTangentAt(pl.u), yaw = Math.atan2(-t.z, t.x), pitch = Math.atan2(t.y, Math.hypot(t.x, t.z));
      let dy = yaw - pl.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); pl.yaw = yaw; pl.bank += (clamp(dy / Math.max(dt, 1e-3) * 1.6, -0.5, 0.5) - pl.bank) * Math.min(1, dt * 2);
      pl.g.position.copy(p); pl.g.rotation.set(0, 0, 0); pl.g.rotation.order = "YXZ"; pl.g.rotation.y = yaw; pl.g.rotation.x = pl.bank; pl.g.rotation.z = pitch;
    }
  }
}

// ------------------------------------------------------------------ volcano
interface Bomb { x: number; y: number; z: number; vx: number; vy: number; vz: number; big: number }
export class Volcano {
  readonly g = new THREE.Group(); readonly x = 150; readonly z = -2150; readonly H = 820; readonly R = 1000; baseY = 0;
  erupting = false; t = 0; power = 1; private glow: THREE.Mesh; private glowMat: THREE.MeshBasicMaterial; private bombs: Bomb[] = []; private bombT = 0; private flowT = 0; private ashT = 0; private hitT = 0; private lastPuff = 0;
  readonly front = { r: 0 };
  constructor(private c: Ctx, parent: THREE.Group) {
    const { H, R } = this; this.baseY = lg(this.x, this.z) - 30;
    const RING = 44, SEGS = 96, pos = new Float32Array((RING + 1) * SEGS * 3), col = new Float32Array((RING + 1) * SEGS * 3), idx: number[] = [];
    const prof: [number, number][] = [[0, 0.78], [0.05, 0.84], [0.1, 0.8], [0.16, 0.64], [0.3, 0.42], [0.5, 0.22], [0.75, 0.05], [1, -0.09]];
    const h = (r: number) => { for (let i = 0; i < prof.length - 1; i++) { const a = prof[i], b = prof[i + 1]; if (r >= a[0] && r <= b[0]) { const t = (r - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * (t * t * (3 - 2 * t) * 0.5 + t * 0.5); } } return 0; };
    const green = new THREE.Color("#3d5b36"), dgreen = new THREE.Color("#2e4a2f"), rock = new THREE.Color("#6a5b50"), ash = new THREE.Color("#343235"), snow = new THREE.Color("#8d8a88"), cc = new THREE.Color();
    for (let i = 0; i <= RING; i++) for (let j = 0; j < SEGS; j++) {
      const rho = i / RING, a = (j / SEGS) * Math.PI * 2, rr = rho * R, k = i * SEGS + j;
      const gully = 1 + 0.09 * Math.sin(a * 11 + Math.sin(a * 3) * 2.2) * Math.min(1, rho * 5) * (1 - rho * 0.5) + 0.04 * Math.sin(a * 23 + rho * 9);
      const yy = h(rho) * H * gully * (rho < 0.14 ? 1 : 1 + 0.02 * Math.sin(rho * 40 + a * 5));
      pos[k * 3] = Math.cos(a) * rr; pos[k * 3 + 1] = yy; pos[k * 3 + 2] = Math.sin(a) * rr;
      if (rho > 0.62) cc.copy(green).lerp(dgreen, Math.sin(a * 7 + rho * 20) * 0.5 + 0.5); else if (rho > 0.34) cc.copy(dgreen).lerp(rock, (0.62 - rho) / 0.28); else if (rho > 0.14) cc.copy(rock).lerp(ash, (0.34 - rho) / 0.2); else cc.copy(ash).lerp(snow, 0.15 + 0.1 * Math.sin(a * 9));
      cc.multiplyScalar(0.88 + 0.2 * Math.sin(a * 17 + rho * 31)); col[k * 3] = cc.r; col[k * 3 + 1] = cc.g; col[k * 3 + 2] = cc.b;
    }
    for (let i = 0; i < RING; i++) for (let j = 0; j < SEGS; j++) { const a = i * SEGS + j, b = i * SEGS + ((j + 1) % SEGS), cc = (i + 1) * SEGS + j, d = (i + 1) * SEGS + ((j + 1) % SEGS); idx.push(a, cc, b, b, cc, d); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true })); mesh.castShadow = true; mesh.receiveShadow = true; this.g.add(mesh);
    this.glowMat = new THREE.MeshBasicMaterial({ color: 0xff6a1a, toneMapped: false, fog: false }); this.glow = new THREE.Mesh(new THREE.CircleGeometry(R * 0.08, 28).rotateX(-Math.PI / 2), this.glowMat); this.glow.position.y = H * 0.8 + 3; this.g.add(this.glow);
    this.g.position.set(this.x, this.baseY, this.z); parent.add(this.g);
  }
  get craterY() { return this.baseY + this.H * 0.82; }
  erupt(power: number) { this.erupting = true; this.t = 0; this.power = power; this.bombs.length = 0; this.bombT = 0; this.front.r = 0; this.hitT = 0; }
  stop() { this.erupting = false; this.bombs.length = 0; this.front.r = 0; }
  update(dt: number) {
    const c = this.c; this.t += dt * (this.erupting ? 1 : 0); const cy = this.craterY;
    // dormant: a thin plume of steam
    this.lastPuff -= dt;
    if (!this.erupting) { this.glowMat.color.setRGB(0.5, 0.18, 0.05); if (this.lastPuff <= 0) { this.lastPuff = 1.5; c.smoke.emit({ x: this.x + rnd(-14, 14), y: cy, z: this.z + rnd(-14, 14), vx: 3, vy: 12, vz: 2, life: 16, s0: 20, s1: 110, r: 0.9, g: 0.9, b: 0.92, a: 0.22, drag: 0.1, buoy: 1.2 }); } return; }
    const t = this.t, P = this.power, live = t < 95 ? 1 : Math.max(0, 1 - (t - 95) / 40);
    this.glowMat.color.setRGB(1, 0.35 + 0.3 * Math.sin(t * 6), 0.05).multiplyScalar(1.6);
    if (t > 5 && live > 0) {
      // ash column + lava fountain
      const n = Math.floor(14 * P * live) + (Math.random() < (14 * P * live) % 1 ? 1 : 0);
      for (let i = 0; i < n; i++) c.smoke.emit({ x: this.x + rnd(-30, 30), y: cy, z: this.z + rnd(-30, 30), vx: rnd(-14, 24), vy: rnd(70, 125), vz: rnd(-14, 24), life: rnd(16, 26), s0: 50, s1: 360, r: 0.13, g: 0.12, b: 0.12, a: 0.86, drag: 0.12, buoy: 0.5 });
      for (let i = 0; i < Math.floor(8 * live * P) + 1; i++) c.fire.emit({ x: this.x + rnd(-20, 20), y: cy, z: this.z + rnd(-20, 20), vx: rnd(-28, 28), vy: rnd(80, 170), vz: rnd(-28, 28), life: rnd(1.4, 2.6), s0: 30, s1: 6, r: 1, g: rnd(0.35, 0.65), b: 0.1, a: 0.95, drag: 0.1, buoy: -8 });
      c.rig.shake = Math.max(c.rig.shake, Math.min(3, c.rig.dist * 0.0006)); c.audio.rumble(0.6 * live);
    }
    // volcanic bombs flung towards the city
    this.bombT -= dt;
    if (t > 8 && t < 85 && this.bombT <= 0) {
      this.bombT = rnd(0.5, 1.3) / P; const ang = (Math.random() - 0.5) * 1.5, dist = rnd(500, 1280), T = rnd(5, 8), tx = this.x + Math.sin(ang) * dist, tz = this.z + Math.cos(ang) * dist;
      this.bombs.push({ x: this.x, y: cy + 10, z: this.z, vx: (tx - this.x) / T, vz: (tz - this.z) / T, vy: (lg(tx, tz) - (cy + 10)) / T + 4.9 * T, big: Math.random() < 0.25 ? 2 : 1 });
    }
    for (let i = this.bombs.length - 1; i >= 0; i--) {
      const b = this.bombs[i]; b.vy -= 9.8 * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
      c.fire.emit({ x: b.x, y: b.y, z: b.z, vx: 0, vy: 0, vz: 0, life: 0.6, s0: 16 * b.big, s1: 4, r: 1, g: 0.5, b: 0.1, a: 0.95, drag: 1, buoy: 0 });
      if (Math.random() < dt * 20) c.smoke.emit({ x: b.x, y: b.y, z: b.z, vx: 0, vy: 1, vz: 0, life: 3, s0: 10, s1: 34, r: 0.2, g: 0.19, b: 0.18, a: 0.5, drag: 0.6, buoy: 0.2 });
      const g = lg(b.x, b.z); if (b.y <= g + 1 && b.vy < 0) { this.bombs.splice(i, 1); this.impact(b.x, g, b.z, b.big); }
    }
    // lava flows creeping down the slope
    this.flowT -= dt; if (this.flowT <= 0 && t > 10 && live > 0) { this.flowT = 0.12; for (const a of [-0.7, -0.25, 0.2, 0.55]) { const s = Math.min(this.R * 0.9, (t - 10) * 9) * rnd(0.3, 1), ang = a + Math.PI / 2 - 0.0, px = this.x + Math.cos(ang) * s * 0.35 + Math.sin(a) * s * 0.9, pz = this.z + Math.abs(Math.cos(a)) * s; c.fire.emit({ x: px, y: lg(px, pz) + 3, z: pz, vx: 0, vy: 1, vz: 0, life: rnd(3, 6), s0: 20, s1: 9, r: 1, g: 0.3, b: 0.04, a: 0.8, drag: 1, buoy: 0 }); } }
    // pyroclastic flow
    if (t > 24 && t < 80) {
      this.front.r = Math.min(1180, (t - 24) * 30 * P); const r = this.front.r;
      for (let k = 0; k < 5; k++) { const a = rnd(-0.75, 0.75), s = rnd(r * 0.4, r), px = this.x + Math.sin(a) * s, pz = this.z + Math.cos(a) * s; c.smoke.emit({ x: px, y: lg(px, pz) + 8, z: pz, vx: Math.sin(a) * 12, vy: rnd(1, 6), vz: Math.cos(a) * 12, life: rnd(5, 8), s0: 50, s1: 150, r: 0.2, g: 0.18, b: 0.17, a: 0.8, drag: 0.5, buoy: 0.5 }); }
      this.hitT -= dt; if (this.hitT <= 0) { this.hitT = 0.5; for (const a of [-0.55, -0.2, 0.15, 0.5]) { const px = this.x + Math.sin(a) * r, pz = this.z + Math.cos(a) * r; for (const id of c.fires.near(px, pz, 70).slice(0, 4)) { if (Math.random() < 0.5) c.destruction.begin(id, Math.sin(a), Math.cos(a), "pyroclastic surge"); else c.fires.ignite(id); } } }
    }
    // ashfall near the camera
    this.ashT -= dt; if (this.ashT <= 0 && t > 18 && live > 0) { this.ashT = 0.03; const cp = c.camera.position; c.smoke.emit({ x: cp.x + rnd(-260, 260), y: cp.y + rnd(-40, 160), z: cp.z + rnd(-260, 260), vx: U.uWind.value * 0.3 + 2, vy: -rnd(6, 11), vz: rnd(-1, 1), life: 6, s0: 2.5, s1: 3.2, r: 0.35, g: 0.34, b: 0.33, a: 0.55, drag: 0.1, buoy: -1.5 }); }
    c.env.stormTarget = t > 8 && live > 0 ? Math.min(0.9, 0.9 * Math.min(1, (t - 8) / 40)) : (live > 0 ? 0 : 0);
    if (t > 135) { this.erupting = false; c.env.stormTarget = 0; c.audio.rumble(0); }
  }
  private impact(x: number, y: number, z: number, big: number) {
    const c = this.c; c.audio.crash(0.4 * big); c.rig.shake = Math.max(c.rig.shake, 0.8 * big);
    for (let k = 0; k < 14 * big; k++) c.fire.emit({ x: x + rnd(-6, 6), y: y + 2, z: z + rnd(-6, 6), vx: rnd(-14, 14), vy: rnd(4, 24), vz: rnd(-14, 14), life: rnd(0.7, 1.6), s0: 16, s1: 4, r: 1, g: rnd(0.35, 0.7), b: 0.1, a: 0.95, drag: 0.5, buoy: 2 });
    dust(c, x, y, z, 10 * big, 16, 0.4);
    for (const id of c.fires.near(x, z, 30 * big)) { const b = c.city.buildings[id]; if (Math.hypot(b.x - x, b.z - z) < 12 * big + b.w * 0.4 && big > 1 && Math.random() < 0.6) c.destruction.begin(id, b.x - x, b.z - z, "lava bomb"); else if (Math.random() < 0.6) c.fires.ignite(id); }
  }
  reset() { this.stop(); this.t = 0; }
}

/** Everything big that is not the city grid: stadium, power station, suspension bridge, airport, volcano. */
export class Structures {
  readonly group = new THREE.Group();
  readonly stadium: Stadium; readonly plant: PowerPlant; readonly bridge: SuspensionBridge; readonly airport: Airport; readonly volcano: Volcano;
  constructor(private ctx: Ctx) {
    ctx.scene.add(this.group);
    this.stadium = new Stadium(ctx, -136, 115, this.group);
    this.plant = new PowerPlant(ctx, -808, 315, this.group);
    this.bridge = new SuspensionBridge(ctx, this.group, 505);
    this.airport = new Airport(this.group);
    this.volcano = new Volcano(ctx, this.group);
  }
  update(dt: number) { this.stadium.update(dt); this.plant.update(dt); this.bridge.update(dt); this.airport.update(dt); this.volcano.update(dt); }
  reset() { this.stadium.reset(); this.plant.reset(); this.bridge.reset(); this.volcano.reset(); }
  /** places of interest the director and the tour like to visit */
  pois() { return [{ x: this.stadium.x, z: this.stadium.z }, { x: this.plant.x, z: this.plant.z }, { x: this.bridge.cx, z: this.bridge.z }, { x: this.airport.x, z: this.airport.z }, { x: 60, z: 160 }]; }
}
