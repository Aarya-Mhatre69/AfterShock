import * as THREE from "three";
import { clamp } from "./util";

export type CamMode = "orbit" | "fly" | "cinematic" | "walk";
const D2R = Math.PI / 180;

/** Orbit / fly / cinematic camera with smoothing, shake and ground clamping. yaw 0 looks north (-z). */
export class CameraRig {
  mode: CamMode = "orbit";
  target = new THREE.Vector3(); dist = 1500; yaw = 25 * D2R; pitch = 32 * D2R;
  private cT = new THREE.Vector3(); private cD = 1500; private cY = 25 * D2R; private cP = 32 * D2R;
  pos = new THREE.Vector3(); flySpeed = 48; private vel = new THREE.Vector3(); private wvel = new THREE.Vector2(); private vy = 0; private crouch = 0; private roll = 0; roofAt: (x: number, z: number) => number = () => 0;
  chaseDist = 300; private chaseYawS: number | null = null; chasePitch = 0.42; chaseSpin = 0.12; chaseYaw: (() => number | null) | null = null; speedLabel = 0;
  shake = 0; private keys = new Set<string>();
  private ptrs = new Map<number, { x: number; y: number; b: number }>();
  private pairStart: { x: number; y: number; span: number } | null = null;
  onTap: (x: number, y: number) => void = () => {};
  onMode: (m: CamMode) => void = () => {};
  private anim: { t: number; dur: number; from: [THREE.Vector3, number, number, number]; to: [THREE.Vector3, number, number, number] } | null = null;
  /** set by main: true if a street-level position is blocked by a building */ blocked: (x: number, z: number) => boolean = () => false; onFly: () => void = () => {}; walkSpawn: (x: number, z: number) => [number, number] = (x, z) => [x, z]; private bob = 0;
  autoSpin = 0.04; chase: (() => THREE.Vector3 | null) | null = null; private bank = 0; private bankC = 0; private shakeT = 0; fov = 50; private fovC = 50;

  constructor(public camera: THREE.PerspectiveCamera, private el: HTMLElement, private ground: (x: number, z: number) => number) {
    let tap: { x: number; y: number } | null = null;
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button });
      tap = this.ptrs.size === 1 && e.isPrimary && e.button === 0 && !e.shiftKey ? { x: e.clientX, y: e.clientY } : null;
      this.anim = null; this.chase = null; this.chaseYaw = null;
    });
    addEventListener("pointerdown", (e) => { if (e.target !== el) tap = null; });
    const move = (e: PointerEvent) => {
      const p = this.ptrs.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      if (!dx && !dy) return;
      if (tap && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) > 5) tap = null;
      if (this.mode === "cinematic") this.setMode("orbit");
      if (this.ptrs.size >= 2) this.pairStart ??= this.measurePair();
      p.x = e.clientX; p.y = e.clientY;
      if (this.pairStart) return;
      const panning = p.b === 2 || p.b === 1 || e.shiftKey;
      if (this.mode === "fly" || this.mode === "walk") { const sn = this.mode === "fly" ? 0.0022 : 0.0030; this.yaw += dx * sn; this.pitch = clamp(this.pitch + dy * sn, -1.35, 1.35); }
      else if (panning) this.pan(-dx, dy);
      else { this.yaw += dx * 0.005; this.pitch = clamp(this.pitch + dy * 0.004, 4 * D2R, 88 * D2R); }
    };
    const up = (e: PointerEvent) => {
      if (!this.ptrs.has(e.pointerId)) return;
      if (e.type === "pointerup") move(e);
      this.flushPair();
      this.ptrs.delete(e.pointerId);
      if (tap && e.type === "pointerup") this.onTap(e.clientX, e.clientY);
      tap = null;
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("lostpointercapture", up);
    el.addEventListener("wheel", (e) => { e.preventDefault(); if (this.mode === "fly") this.flySpeed = clamp(this.flySpeed * (e.deltaY < 0 ? 1.15 : 0.87), 6, 500); else this.zoom(Math.exp(clamp(e.deltaY, -140, 140) * 0.0021)); }, { passive: false });
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    addEventListener("keydown", (e) => { if ((e.target as HTMLElement)?.tagName === "INPUT") return; this.keys.add(e.code); if (e.code === "KeyF") this.setMode(this.mode === "fly" ? "orbit" : "fly"); if (e.code === "KeyG") this.setMode(this.mode === "walk" ? "orbit" : "walk"); if (e.code === "Escape" && (this.mode === "walk" || this.mode === "fly")) this.setMode("orbit"); if (e.code === "KeyC") this.setMode(this.mode === "cinematic" ? "orbit" : "cinematic"); });
    addEventListener("keyup", (e) => this.keys.delete(e.code)); addEventListener("blur", () => { this.keys.clear(); this.ptrs.clear(); this.pairStart = null; tap = null; });
    this.cT.copy(this.target);
  }

  private measurePair() {
    const [a, b] = this.ptrs.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.hypot(a.x - b.x, a.y - b.y) };
  }
  // Both fingers report separately. Consume their combined motion once per frame or before a finger leaves.
  private flushPair() {
    if (!this.pairStart) return;
    const { x, y, span } = this.measurePair(), prev = this.pairStart; this.pairStart = null;
    if (this.mode === "orbit" && (x !== prev.x || y !== prev.y)) this.pan(prev.x - x, y - prev.y);
    if (span >= 8 && prev.span >= 8) this.zoom(prev.span / span); // ignore nearly coincident fingers
  }

  private fwd(y: number, p: number, o: THREE.Vector3) { return o.set(Math.sin(y) * Math.cos(p), -Math.sin(p), -Math.cos(y) * Math.cos(p)); }
  private zoom(f: number) { this.dist = clamp(this.dist * f, 18, 9000); }
  private pan(dx: number, dy: number) {
    const k = this.dist * 0.0016, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.target.x += (dx * cy + dy * sy) * k; this.target.z += (dx * sy - dy * cy) * k;
    this.clampT();
  }
  private clampT() { this.target.x = clamp(this.target.x, -2600, 2600); this.target.z = clamp(this.target.z, -2600, 2600); this.target.y = Math.max(0, this.ground(this.target.x, this.target.z)); }

  set(target: THREE.Vector3, dist: number, yawDeg: number, pitchDeg: number, snap = false) {
    this.target.copy(target); this.dist = dist; this.yaw = yawDeg * D2R; this.pitch = pitchDeg * D2R;
    if (this.mode !== "orbit") this.setMode("orbit");
    if (snap) { this.cT.copy(this.target); this.cD = dist; this.cY = this.yaw; this.cP = this.pitch; }
  }
  flyTo(target: THREE.Vector3, dist: number, yawDeg: number, pitchDeg: number, dur = 3.6, internal = false) {
    if (this.mode === "fly" || this.mode === "walk") this.setMode("orbit"); if (!internal) this.onFly();
    let ty = yawDeg * D2R; ty = this.cY + Math.atan2(Math.sin(ty - this.cY), Math.cos(ty - this.cY));
    this.anim = { t: 0, dur, from: [this.cT.clone(), this.cD, this.cY, this.cP], to: [target.clone(), dist, ty, pitchDeg * D2R] };
  }
  /** follow a moving target; yaw (optional) makes the camera sit behind it */
  startChase(fn: () => THREE.Vector3 | null, o: { dist?: number; pitch?: number; spin?: number; yaw?: (() => number | null) | null } = {}) {
    if (this.mode !== "orbit") this.setMode("orbit"); this.chaseYawS = null; this.chase = fn; this.chaseDist = o.dist ?? 300; this.chasePitch = o.pitch ?? 0.42; this.chaseSpin = o.spin ?? 0.12; this.chaseYaw = o.yaw ?? null; this.anim = null;
  }
  setMode(m: CamMode) {
    if (m === this.mode) return;
    const wasWalk = this.mode === "walk";
    if (m === "fly") { this.pos.copy(this.camera.position); this.yaw = this.cY; this.pitch = this.cP; }
    else if (m === "walk") { if (this.mode === "fly") this.pos.set(this.pos.x, 0, this.pos.z); else this.pos.set(this.target.x, 0, this.target.z); { const [sx, sz] = this.walkSpawn(this.pos.x, this.pos.z); this.pos.x = sx; this.pos.z = sz; } this.pos.y = this.ground(this.pos.x, this.pos.z) + 1.75; this.yaw = this.cY; this.pitch = 0.06; this.bob = 0; }
    else if (wasWalk) { const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw); this.target.set(this.pos.x + sy * 90, 0, this.pos.z - cy * 90); this.target.y = this.ground(this.target.x, this.target.z); this.dist = 260; this.pitch = 0.5; this.cT.copy(this.target); this.cD = 260; this.cY = this.yaw; this.cP = 0.5; }
    else if (this.mode === "fly") { const f = this.fwd(this.yaw, this.pitch, new THREE.Vector3()); const d = f.y < -0.05 ? clamp((this.pos.y - this.ground(this.pos.x, this.pos.z)) / -f.y, 150, 4000) : 700; this.target.copy(this.pos).addScaledVector(f, d); this.target.y = this.ground(this.target.x, this.target.z); this.dist = d; this.cT.copy(this.target); this.cD = d; this.cY = this.yaw; this.cP = this.pitch; }
    this.mode = m; this.anim = null; this.chase = null; this.chaseYaw = null; this.vel.set(0, 0, 0); this.wvel.set(0, 0); this.vy = 0; this.roll = 0; this.fov = m === "walk" ? 68 : 50; const nr = m === "walk" ? 0.6 : 3; if (this.camera.near !== nr) { this.camera.near = nr; this.camera.updateProjectionMatrix(); } this.onMode(m);
  }

  update(dt: number) {
    this.flushPair();
    const k = 1 - Math.exp(-dt * 5);
    const ks = this.keys, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    if (this.mode === "walk") {
      const run = ks.has("ShiftLeft"), crouching = ks.has("KeyV") || ks.has("ControlLeft"), top = (run ? 11 : crouching ? 2.2 : 5.2), fx = sy, fz = -cy; let mx = 0, mz = 0;
      if (ks.has("KeyW") || ks.has("ArrowUp")) { mx += fx; mz += fz; } if (ks.has("KeyS") || ks.has("ArrowDown")) { mx -= fx; mz -= fz; } if (ks.has("KeyD")) { mx += cy; mz += sy; } if (ks.has("KeyA")) { mx -= cy; mz -= sy; }
      if (ks.has("ArrowLeft")) this.yaw -= dt * 1.6; if (ks.has("ArrowRight")) this.yaw += dt * 1.6;
      const l = Math.hypot(mx, mz); if (l > 0) { mx /= l; mz /= l; }
      const ka = 1 - Math.exp(-dt * (l > 0 ? 9 : 12)); this.wvel.x += (mx * top - this.wvel.x) * ka; this.wvel.y += (mz * top - this.wvel.y) * ka;
      const spd = Math.hypot(this.wvel.x, this.wvel.y);
      if (spd > 0.05) { const nx = this.pos.x + this.wvel.x * dt, nz = this.pos.z + this.wvel.y * dt; if (!this.blocked(nx, nz)) { this.pos.x = nx; this.pos.z = nz; } else if (!this.blocked(nx, this.pos.z)) { this.pos.x = nx; this.wvel.y = 0; } else if (!this.blocked(this.pos.x, nz)) { this.pos.z = nz; this.wvel.x = 0; } else this.wvel.set(0, 0); this.bob += dt * (3.2 + spd * 0.85); }
      this.pos.x = clamp(this.pos.x, -1250, 1250); this.pos.z = clamp(this.pos.z, -1250, 1250);
      this.crouch += ((crouching ? 0.7 : 0) - this.crouch) * Math.min(1, dt * 9);
      const floor = this.ground(this.pos.x, this.pos.z) + 1.75 - this.crouch;
      if (ks.has("Space") && this.pos.y <= floor + 0.05) this.vy = 4.6; this.vy -= 12 * dt; this.pos.y += this.vy * dt; if (this.pos.y < floor) { this.pos.y = Math.min(floor, this.pos.y + (floor - this.pos.y) * Math.min(1, dt * 14) + (this.vy < 0 ? 0 : 0)); if (this.pos.y >= floor - 0.02) this.pos.y = floor; this.vy = 0; }
      this.fov = (run && spd > 7 ? 74 : 68);
      const f = this.fwd(this.yaw, this.pitch, new THREE.Vector3()), amp = Math.min(1, spd / 6) * (run ? 0.09 : 0.055);
      this.camera.position.set(this.pos.x + Math.cos(this.bob * 0.5) * amp * 0.5 * cy, this.pos.y + Math.sin(this.bob) * amp, this.pos.z + Math.cos(this.bob * 0.5) * amp * 0.5 * sy); this.camera.lookAt(this.camera.position.clone().add(f));
      this.speedLabel = spd;
    } else if (this.mode === "fly") {
      const f = this.fwd(this.yaw, this.pitch, new THREE.Vector3()), r = new THREE.Vector3(cy, 0, sy), boost = ks.has("ShiftLeft") ? 3 : ks.has("KeyZ") ? 0.35 : 1, want = new THREE.Vector3();
      if (ks.has("KeyW")) want.add(f); if (ks.has("KeyS")) want.addScaledVector(f, -1); if (ks.has("KeyD")) want.add(r); if (ks.has("KeyA")) want.addScaledVector(r, -1);
      if (ks.has("KeyE") || ks.has("Space")) want.y += 1; if (ks.has("KeyQ") || ks.has("ControlLeft")) want.y -= 1;
      if (want.lengthSq() > 0) want.normalize().multiplyScalar(this.flySpeed * boost);
      this.vel.lerp(want, 1 - Math.exp(-dt * (want.lengthSq() > 0 ? 2.6 : 3.4)));
      const nx = this.pos.x + this.vel.x * dt, ny = this.pos.y + this.vel.y * dt, nz = this.pos.z + this.vel.z * dt;
      if (this.roofAt(nx, nz) + 1.5 > ny && this.roofAt(this.pos.x, this.pos.z) + 1.5 <= this.pos.y + 0.001 && this.roofAt(nx, nz) > 0) { /* would enter a building: slide */ if (this.roofAt(nx, this.pos.z) + 1.5 <= ny) this.pos.x = nx; if (this.roofAt(this.pos.x, nz) + 1.5 <= ny) this.pos.z = nz; this.pos.y = ny; this.vel.x *= 0.5; this.vel.z *= 0.5; } else { this.pos.set(nx, ny, nz); }
      this.pos.y = Math.max(this.pos.y, this.ground(this.pos.x, this.pos.z) + 2.5);
      const lat = this.vel.x * cy + this.vel.z * sy; this.roll += (-lat * 0.0035 - this.roll) * Math.min(1, dt * 4); this.speedLabel = this.vel.length();
      this.fov = 50 + Math.min(14, this.vel.length() / Math.max(1, this.flySpeed) * 5);
      this.camera.position.copy(this.pos); this.camera.lookAt(this.pos.clone().add(f)); this.camera.rotation.z += this.roll;
    } else {
      if (this.mode === "cinematic") { this.yaw += this.autoSpin * dt; this.pitch += (24 * D2R - this.pitch) * dt * 0.3; }
      const sp = this.dist * 0.9 * dt;
      if (ks.has("KeyW")) { this.target.x += sy * sp; this.target.z -= cy * sp; this.clampT(); } if (ks.has("KeyS")) { this.target.x -= sy * sp; this.target.z += cy * sp; this.clampT(); }
      if (ks.has("KeyD")) { this.target.x += cy * sp; this.target.z += sy * sp; this.clampT(); } if (ks.has("KeyA")) { this.target.x -= cy * sp; this.target.z -= sy * sp; this.clampT(); }
      if (ks.has("ArrowLeft")) this.yaw -= dt; if (ks.has("ArrowRight")) this.yaw += dt;
      if (ks.has("Equal")) this.zoom(1 - dt); if (ks.has("Minus")) this.zoom(1 + dt);
      if (this.chase) { const t = this.chase(); if (t) { { const kx = 1 - Math.exp(-dt * 1.9), ky = 1 - Math.exp(-dt * 0.9); this.target.x += (t.x - this.target.x) * kx; this.target.z += (t.z - this.target.z) * kx; this.target.y += (t.y - this.target.y) * ky; } this.dist += (this.chaseDist - this.dist) * Math.min(1, dt * 1.5); const cy2 = this.chaseYaw?.(); if (cy2 != null) { this.chaseYawS = this.chaseYawS == null ? cy2 : this.chaseYawS + Math.atan2(Math.sin(cy2 - this.chaseYawS), Math.cos(cy2 - this.chaseYawS)) * Math.min(1, dt * 0.9); this.yaw += Math.atan2(Math.sin(this.chaseYawS - this.yaw), Math.cos(this.chaseYawS - this.yaw)) * Math.min(1, dt * 1.1); } else this.yaw += dt * this.chaseSpin; this.pitch += (this.chasePitch - this.pitch) * Math.min(1, dt * 0.8); } else { this.chase = null; this.chaseYaw = null; } }
      if (this.anim) {
        const a = this.anim; a.t += dt; const u = clamp(a.t / a.dur, 0, 1), e = u * u * u * (u * (u * 6 - 15) + 10), arc = Math.sin(Math.PI * e);
        this.cT.lerpVectors(a.from[0], a.to[0], e); this.cD = a.from[1] + (a.to[1] - a.from[1]) * e + arc * 0.22 * Math.max(a.from[1], a.to[1]); this.cY = a.from[2] + (a.to[2] - a.from[2]) * e; this.cP = a.from[3] + (a.to[3] - a.from[3]) * e + arc * 0.07; this.bank = Math.sin(Math.PI * 2 * e) * 0.03 * Math.min(1, Math.abs(a.to[2] - a.from[2]));
        this.target.copy(this.cT); this.dist = this.cD; this.yaw = this.cY; this.pitch = this.cP; if (u >= 1) { this.anim = null; this.bank = 0; }
      } else { this.cT.lerp(this.target, k); this.cD += (this.dist - this.cD) * (1 - Math.exp(-dt * 7.5)); this.cY += (this.yaw - this.cY) * k; this.cP += (this.pitch - this.cP) * k; }
      const f = this.fwd(this.cY, this.cP, new THREE.Vector3());
      this.camera.position.copy(this.cT).addScaledVector(f, -this.cD);
      const gy = this.ground(this.camera.position.x, this.camera.position.z) + 4;
      if (this.camera.position.y < gy) this.camera.position.y += (gy - this.camera.position.y) * (this.chase ? Math.min(1, dt * 6) : 1);
      this.camera.lookAt(this.camera.position.clone().add(f));
    }
    // cinematic finish: eased roll, gentle FOV push on impact, smooth (low-frequency) camera shake
    this.bankC += (this.bank - this.bankC) * Math.min(1, dt * 4);
    this.fovC += ((this.fov + Math.min(10, this.shake * 1.6)) - this.fovC) * Math.min(1, dt * 3);
    if (Math.abs(this.camera.fov - this.fovC) > 0.01) { this.camera.fov = this.fovC; this.camera.updateProjectionMatrix(); }
    this.shakeT += dt;
    if (this.shake > 0.0005) {
      const s = this.shake * (this.chase ? 0.45 : 1.5), t = this.shakeT, n = (f: number, o: number) => Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.31 + o * 1.7) * 0.4;
      this.camera.position.x += n(13, 0) * s; this.camera.position.y += n(17, 2) * s * 0.7; this.camera.position.z += n(11, 4) * s;
      this.camera.rotation.z += n(9, 1) * s * 0.004;
    }
    if (this.bankC) this.camera.rotation.z += this.bankC;
  }
}
