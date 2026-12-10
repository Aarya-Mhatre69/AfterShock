import * as THREE from "three";
import { GLSL_COMMON, U } from "../render/shared";
import { groundY } from "../world/terrain";
import { rng } from "../util";

export interface Emit { x: number; y: number; z: number; vx?: number; vy?: number; vz?: number; life: number; s0: number; s1: number; r: number; g: number; b: number; a: number; drag?: number; buoy?: number; }

/** CPU-simulated billboard pool (smoke/dust: normal blending, fire/sparks: additive). */
export class SpritePool {
  readonly points: THREE.Points;
  private n: number; private head = 0;
  private px: Float32Array; private py: Float32Array; private pz: Float32Array;
  private vx: Float32Array; private vy: Float32Array; private vz: Float32Array;
  private age: Float32Array; private life: Float32Array; private s0: Float32Array; private s1: Float32Array;
  private col: Float32Array; private a0: Float32Array; private drag: Float32Array; private buoy: Float32Array; private seed: Float32Array;
  private posA: THREE.BufferAttribute; private sizeA: THREE.BufferAttribute; private colA: THREE.BufferAttribute;
  readonly material: THREE.ShaderMaterial;
  alive = 0;

  constructor(n: number, additive: boolean) {
    this.n = n;
    const f = () => new Float32Array(n);
    this.px = f(); this.py = f(); this.pz = f(); this.vx = f(); this.vy = f(); this.vz = f(); this.age = f(); this.life = f(); this.s0 = f(); this.s1 = f(); this.a0 = f(); this.drag = f(); this.buoy = f(); this.seed = f();
    this.col = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { this.age[i] = 1; this.life[i] = 1; this.seed[i] = Math.random(); }
    const g = new THREE.BufferGeometry();
    this.posA = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.sizeA = new THREE.BufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);   // size, alpha
    this.colA = new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage);    // rgb, seed
    g.setAttribute("position", this.posA); g.setAttribute("aSA", this.sizeA); g.setAttribute("aCol", this.colA);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.material = new THREE.ShaderMaterial({
      uniforms: { ...U, uScale: { value: 800 } }, defines: additive ? { ADD: 1 } : {},
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, fog: false,
      vertexShader: `attribute vec2 aSA; attribute vec4 aCol; uniform float uScale; varying vec4 vC; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSA.x * uScale / max(-mv.z, 1.0), 0.0, 700.0); vC = aCol; vA = aSA.y; }`,
      fragmentShader: `${GLSL_COMMON} varying vec4 vC; varying float vA;
        void main(){ vec2 p = gl_PointCoord * 2.0 - 1.0; float r = dot(p, p); if (r > 1.0 || vA < 0.002) discard;
          float n = vnoise(p * 2.5 + vC.a * 31.0 + uTime * 0.15) * 0.6 + vnoise(p * 6.0 + vC.a * 11.0) * 0.4;
          float a = smoothstep(1.0, 0.05, r) * (0.45 + 0.9 * n) * vA;
          #ifdef ADD
          gl_FragColor = vec4(vC.rgb * a, a);
          #else
          vec3 lit = (uZenith * 0.45 + uSunColor * 0.5 + vec3(0.07)) * (1.0 - 0.8 * uNight) + vec3(0.02, 0.025, 0.04) * uNight + vec3(0.5, 0.55, 0.7) * uFlash;
          gl_FragColor = vec4(vC.rgb * lit, a);
          #endif
        }`,
    });
    this.points = new THREE.Points(g, this.material); this.points.frustumCulled = false; this.points.renderOrder = additive ? 8 : 7;
  }

  emit(e: Emit) {
    const i = this.head; this.head = (this.head + 1) % this.n;
    this.px[i] = e.x; this.py[i] = e.y; this.pz[i] = e.z; this.vx[i] = e.vx ?? 0; this.vy[i] = e.vy ?? 0; this.vz[i] = e.vz ?? 0;
    this.age[i] = 0; this.life[i] = e.life; this.s0[i] = e.s0; this.s1[i] = e.s1; this.col[i * 3] = e.r; this.col[i * 3 + 1] = e.g; this.col[i * 3 + 2] = e.b; this.a0[i] = e.a; this.drag[i] = e.drag ?? 0.6; this.buoy[i] = e.buoy ?? 0; this.seed[i] = Math.random();
  }

  update(dt: number, scale: number) {
    this.material.uniforms.uScale.value = scale;
    const pa = this.posA.array as Float32Array, sa = this.sizeA.array as Float32Array, ca = this.colA.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < this.n; i++) {
      const a = this.age[i] + dt;
      if (a >= this.life[i]) { if (this.age[i] < this.life[i]) { sa[i * 2] = 0; sa[i * 2 + 1] = 0; } this.age[i] = this.life[i]; continue; }
      this.age[i] = a; alive++;
      const k = Math.exp(-this.drag[i] * dt);
      this.vx[i] *= k; this.vz[i] *= k; this.vy[i] = this.vy[i] * k + this.buoy[i] * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      const t = a / this.life[i];
      pa[i * 3] = this.px[i]; pa[i * 3 + 1] = this.py[i]; pa[i * 3 + 2] = this.pz[i];
      sa[i * 2] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(t);
      sa[i * 2 + 1] = this.a0[i] * Math.min(1, t * 8) * (1 - t) * (1 - t * 0.2);
      ca[i * 4] = this.col[i * 3]; ca[i * 4 + 1] = this.col[i * 3 + 1]; ca[i * 4 + 2] = this.col[i * 3 + 2]; ca[i * 4 + 3] = this.seed[i];
    }
    this.alive = alive;
    this.posA.needsUpdate = this.sizeA.needsUpdate = this.colA.needsUpdate = true;
  }
  clear() { this.age.fill(1); this.life.fill(1); (this.sizeA.array as Float32Array).fill(0); this.sizeA.needsUpdate = true; }
}

/** Falling chunks of rubble: instanced boxes with ballistic motion and ground bounce. */
export class Debris {
  readonly mesh: THREE.InstancedMesh;
  private n: number; private head = 0;
  private p: Float32Array; private v: Float32Array; private rot: Float32Array; private spin: Float32Array; private sz: Float32Array; private rest: Uint8Array;
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private e = new THREE.Euler(); private pos = new THREE.Vector3(); private s = new THREE.Vector3();
  constructor(n = 3000) {
    this.n = n; this.p = new Float32Array(n * 3); this.v = new Float32Array(n * 3); this.rot = new Float32Array(n * 3); this.spin = new Float32Array(n * 3); this.sz = new Float32Array(n); this.rest = new Uint8Array(n).fill(1);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 }), n);
    const r = rng(5), c = new THREE.Color();
    for (let i = 0; i < n; i++) { this.mesh.setColorAt(i, c.setScalar(0.25 + r() * 0.35)); this.s.set(0, 0, 0); this.m.compose(this.pos.set(0, -999, 0), this.q.identity(), this.s); this.mesh.setMatrixAt(i, this.m); }
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.mesh.frustumCulled = false; this.mesh.castShadow = true;
  }
  spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number) {
    const i = this.head; this.head = (this.head + 1) % this.n;
    this.p[i * 3] = x; this.p[i * 3 + 1] = y; this.p[i * 3 + 2] = z; this.v[i * 3] = vx; this.v[i * 3 + 1] = vy; this.v[i * 3 + 2] = vz; this.sz[i] = size; this.rest[i] = 0;
    for (let k = 0; k < 3; k++) { this.rot[i * 3 + k] = Math.random() * 6; this.spin[i * 3 + k] = (Math.random() - 0.5) * 8; }
  }
  update(dt: number) {
    let dirty = false;
    for (let i = 0; i < this.n; i++) {
      if (this.rest[i]) continue; dirty = true;
      const b = i * 3;
      this.v[b + 1] -= 9.8 * dt;
      this.p[b] += this.v[b] * dt; this.p[b + 1] += this.v[b + 1] * dt; this.p[b + 2] += this.v[b + 2] * dt;
      const gy = groundY(Math.max(-1300, Math.min(1300, this.p[b])), Math.max(-1300, Math.min(1300, this.p[b + 2]))) + this.sz[i] * 0.4;
      if (this.p[b + 1] < gy) {
        this.p[b + 1] = gy; this.v[b + 1] *= -0.28; this.v[b] *= 0.6; this.v[b + 2] *= 0.6;
        for (let k = 0; k < 3; k++) this.spin[b + k] *= 0.5;
        if (Math.abs(this.v[b + 1]) < 0.8) this.rest[i] = 1;
      }
      for (let k = 0; k < 3; k++) this.rot[b + k] += this.spin[b + k] * dt;
      this.e.set(this.rot[b], this.rot[b + 1], this.rot[b + 2]); this.q.setFromEuler(this.e);
      this.pos.set(this.p[b], this.p[b + 1], this.p[b + 2]); this.s.set(this.sz[i], this.sz[i] * 0.7, this.sz[i] * 0.9);
      this.m.compose(this.pos, this.q, this.s); this.mesh.setMatrixAt(i, this.m);
    }
    if (dirty) this.mesh.instanceMatrix.needsUpdate = true;
  }
  clear() { this.rest.fill(1); for (let i = 0; i < this.n; i++) { this.m.makeScale(0, 0, 0); this.mesh.setMatrixAt(i, this.m); } this.mesh.instanceMatrix.needsUpdate = true; }
}

/** GPU-animated rain streaks that follow the camera. */
export class Rain {
  readonly lines: THREE.LineSegments;
  private mat: THREE.ShaderMaterial;
  amount = 0;
  constructor(n = 9000) {
    const pos = new Float32Array(n * 6), rnd = new Float32Array(n * 2), tail = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const x = Math.random(), y = Math.random(), z = Math.random(), r = Math.random();
      for (let k = 0; k < 2; k++) { pos[i * 6 + k * 3] = x; pos[i * 6 + k * 3 + 1] = y; pos[i * 6 + k * 3 + 2] = z; rnd[i * 2 + k] = r; tail[i * 2 + k] = k; }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3)); g.setAttribute("aR", new THREE.BufferAttribute(rnd, 1)); g.setAttribute("aT", new THREE.BufferAttribute(tail, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...U, uCam: { value: new THREE.Vector3() }, uAmt: { value: 0 } }, transparent: true, depthWrite: false, fog: false,
      vertexShader: `attribute float aR; attribute float aT; uniform vec3 uCam; uniform float uTime, uAmt, uWind; varying float vA;
        void main(){
          vec3 b = position; float H = 160.0, W = 260.0;
          float fall = 55.0 + 20.0 * aR;
          float y = mod(b.y * H - uTime * fall, H);
          vec3 wind = vec3(14.0 * uAmt, 0.0, 6.0 * uAmt);
          vec3 off = vec3((b.x - 0.5) * W, y - 40.0, (b.z - 0.5) * W);
          vec3 snap = floor(uCam / W + 0.5) * 0.0;
          vec3 p = uCam + off + snap - wind * (y / fall) * 0.0;
          p.x = uCam.x + mod(off.x + uCam.x * 0.0 + W * 0.5, W) - W * 0.5; p.z = uCam.z + mod(off.z + W * 0.5, W) - W * 0.5;
          vec3 head = p; vec3 tl = p + vec3(wind.x, fall, wind.z) * 0.035 * 1.0;
          vec3 wp = aT < 0.5 ? head : tl;
          vA = (aR < uAmt ? 1.0 : 0.0) * (aT < 0.5 ? 0.0 : 0.55);
          gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
        }`,
      fragmentShader: `uniform float uNight, uFlash; varying float vA;
        void main(){ if (vA < 0.01) discard; vec3 c = mix(vec3(0.75, 0.8, 0.9), vec3(0.25, 0.3, 0.4), uNight) + vec3(0.6) * uFlash; gl_FragColor = vec4(c, vA * 0.55); }`,
    });
    this.lines = new THREE.LineSegments(g, this.mat); this.lines.frustumCulled = false; this.lines.renderOrder = 9; this.lines.visible = false;
  }
  update(cam: THREE.Vector3) { this.mat.uniforms.uCam.value.copy(cam); this.mat.uniforms.uAmt.value = this.amount; this.lines.visible = this.amount > 0.01; }
}

/** Jagged lightning bolts. */
export class Lightning {
  readonly group = new THREE.Group();
  private mat = new THREE.LineBasicMaterial({ color: 0xcfd9ff, transparent: true, opacity: 1, fog: false, depthWrite: false, blending: THREE.AdditiveBlending });
  private life = 0;
  strike(x: number, z: number) {
    this.group.clear();
    const pts: number[] = [];
    const branch = (sx: number, sy: number, sz: number, ex: number, ez: number, segs: number, depth: number) => {
      let cx = sx, cy = sy, cz = sz;
      for (let i = 1; i <= segs; i++) {
        const t = i / segs, ny = sy + (groundY(Math.max(-1300, Math.min(1300, ex)), Math.max(-1300, Math.min(1300, ez))) - sy) * t;
        const nx = sx + (ex - sx) * t + (Math.random() - 0.5) * 60 * (1 - t * 0.5), nz = sz + (ez - sz) * t + (Math.random() - 0.5) * 60 * (1 - t * 0.5);
        pts.push(cx, cy, cz, nx, ny, nz);
        if (depth < 2 && Math.random() < 0.18) branch(nx, ny, nz, nx + (Math.random() - 0.5) * 400, nz + (Math.random() - 0.5) * 400, 6, depth + 1);
        cx = nx; cy = ny; cz = nz;
      }
    };
    branch(x + (Math.random() - 0.5) * 300, 900, z + (Math.random() - 0.5) * 300, x, z, 22, 0);
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    const l = new THREE.LineSegments(g, this.mat); l.frustumCulled = false; l.renderOrder = 10; this.group.add(l); this.life = 0.22; this.mat.opacity = 1;
  }
  update(dt: number) { if (this.life > 0) { this.life -= dt; this.mat.opacity = Math.max(0, this.life / 0.22) * (Math.random() > 0.3 ? 1 : 0.3); if (this.life <= 0) this.group.clear(); } }
}
