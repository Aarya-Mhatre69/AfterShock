import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CityData } from "./world/cityGen";
import type { FloodSim } from "./sim/floodSim";
import { URBAN_R, groundY, riverDist, urbanDist } from "./world/terrain";
import { HALF } from "./config";
import { rng } from "./util";

interface Car { axis: 0 | 1; line: number; s: number; dir: 1 | -1; speed: number; state: 0 | 1 | 2; x: number; y: number; z: number; yaw: number; vx: number; vz: number; bob: number }
const UP = new THREE.Vector3(0, 1, 0);

/** Left-hand traffic on the street grid. Cars stop in quakes and are swept away by floodwater. */
export class Traffic {
  readonly group = new THREE.Group();
  private cars: Car[] = []; private mesh: THREE.InstancedMesh; private lights: THREE.InstancedMesh;
  private lightMat = new THREE.MeshBasicMaterial({ color: 0xffffff }); private frozen = false;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private v2 = new THREE.Vector2();

  constructor(private city: CityData, private flood: FloodSim, count = 520) {
    const r = rng(404);
    const part = (w: number, h: number, d: number, x: number, y: number, z: number, c: [number, number, number]) => {
      const g = new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(); const a = new Float32Array(g.attributes.position.count * 3); for (let i = 0; i < a.length; i += 3) { a[i] = c[0]; a[i + 1] = c[1]; a[i + 2] = c[2]; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g;
    };
    const geo = mergeGeometries([part(4.4, 0.85, 1.8, 0, 0.75, 0, [1, 1, 1]), part(2.3, 0.7, 1.6, -0.2, 1.52, 0, [0.12, 0.15, 0.18]), part(4.2, 0.3, 1.7, 0, 0.3, 0, [0.05, 0.05, 0.05])])!;
    this.mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5 }), count);
    const lg = mergeGeometries([new THREE.BoxGeometry(0.1, 0.2, 0.4).translate(2.2, 0.8, 0.55), new THREE.BoxGeometry(0.1, 0.2, 0.4).translate(2.2, 0.8, -0.55)])!;
    this.lights = new THREE.InstancedMesh(lg, this.lightMat, count);
    const pal = ["#e8e8e8", "#1b1c1e", "#a8a9ad", "#b3242b", "#2a4f8f", "#f2f2f0", "#d9b14a", "#3b5a46", "#e8e8e8", "#bfc4c9"]; const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const axis = (r() < 0.5 ? 0 : 1) as 0 | 1, lines = axis === 0 ? city.xs : city.zs, line = Math.floor(r() * lines.length);
      const car: Car = { axis, line, s: (r() * 2 - 1) * HALF, dir: r() < 0.5 ? 1 : -1, speed: 6 + r() * 7 + (lines[line].major ? 3 : 0), state: 0, x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, bob: r() * 6 };
      this.place(car); if (!this.ok(car)) { car.s = 0; this.place(car); }
      this.cars.push(car); this.mesh.setColorAt(i, col.set(pal[Math.floor(r() * pal.length)]));
    }
    this.mesh.frustumCulled = false; this.lights.frustumCulled = false; this.mesh.castShadow = true;
    this.group.add(this.mesh, this.lights); this.update(0, 0);
  }

  freeze(b: boolean) { this.frozen = b; }
  reset() { for (const c of this.cars) { c.state = 0; c.vx = c.vz = 0; this.place(c); if (!this.ok(c)) { c.s = 0; this.place(c); } } }

  private place(c: Car) {
    const ln = (c.axis === 0 ? this.city.xs : this.city.zs)[c.line], off = c.dir * ln.hw * 0.5;
    if (c.axis === 0) { c.x = ln.pos + off; c.z = c.s; c.yaw = Math.atan2(-c.dir, 0); }
    else { c.x = c.s; c.z = ln.pos - off; c.yaw = Math.atan2(0, c.dir); }
  }
  private bridgeDeck(c: Car) {
    const ln = (c.axis === 0 ? this.city.xs : this.city.zs)[c.line]; const ax = c.axis === 0 ? "x" : "z";
    for (const b of this.city.bridges) if (b.axis === ax && Math.abs(b.pos - ln.pos) < 1 && c.s > b.a && c.s < b.b) return b.deck;
    return null;
  }
  private ok(c: Car) { if (Math.abs(c.x) > HALF - 5 || Math.abs(c.z) > HALF - 5) return false; if (!(c.axis === 0 ? this.city.xs : this.city.zs)[c.line].major && urbanDist(c.x, c.z) > URBAN_R + 10) return false; return this.bridgeDeck(c) !== null || (groundY(c.x, c.z) > 0.9 && riverDist(c.x, c.z) > 2); }

  update(dt: number, night: number) {
    const f = this.flood, cars = this.cars, city = this.city;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      if (c.state === 0) {
        const wet = f.active ? f.depthAt(c.x, c.z) : 0;
        if (wet > 0.3) { c.state = 2; }
        else if (!this.frozen && dt > 0) {
          const old = c.s; c.s += c.dir * c.speed * dt; const lo = Math.min(old, c.s), hi = Math.max(old, c.s);
          const cross = c.axis === 0 ? city.zs : city.xs, ln = (c.axis === 0 ? city.xs : city.zs)[c.line];
          for (let k = 0; k < cross.length; k++) if (cross[k].pos > lo && cross[k].pos <= hi && Math.random() < 0.28) { const np = cross[k].pos; c.axis = (1 - c.axis) as 0 | 1; c.line = k; c.s = ln.pos; c.dir = Math.random() < 0.5 ? 1 : -1; void np; break; }
          this.place(c);
          if (!this.ok(c)) { c.dir = -c.dir as 1 | -1; c.s = old; this.place(c); }
        } else this.place(c);
        const deck = this.bridgeDeck(c); c.y = deck !== null ? deck : groundY(c.x, c.z);
      }
      if (c.state === 2) {
        const w = f.depthAt(c.x, c.z);
        if (w < 0.12) c.state = 1; else {
          f.flowAt(c.x, c.z, this.v2); c.vx += (this.v2.x - c.vx) * Math.min(1, dt * 1.5); c.vz += (this.v2.y - c.vz) * Math.min(1, dt * 1.5);
          const sp = f.timeScale; c.x += c.vx * dt * sp * 0.5; c.z += c.vz * dt * sp * 0.5; c.bob += dt * 2;
          c.y = groundY(Math.max(-1300, Math.min(1300, c.x)), Math.max(-1300, Math.min(1300, c.z))) + Math.min(w, 2.2) * 0.8 - 0.5 + Math.sin(c.bob) * 0.1; if (Math.hypot(c.vx, c.vz) > 0.3) c.yaw = Math.atan2(-c.vz, c.vx) + Math.sin(c.bob * 0.5) * 0.3;
        }
      }
      const tilt = c.state === 2 ? 0.25 * Math.sin(c.bob * 0.8) : c.state === 1 ? 0.12 : 0;
      this.q.setFromAxisAngle(UP, c.yaw); this.p.set(c.x, c.y + 0.05, c.z);
      this.q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), tilt));
      this.m.compose(this.p, this.q, this.s); this.mesh.setMatrixAt(i, this.m); this.lights.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true; this.lights.instanceMatrix.needsUpdate = true;
    this.lightMat.color.setRGB(1, 0.9, 0.7).multiplyScalar(0.05 + night * 4);
  }
}
