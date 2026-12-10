import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { clamp } from "../util";
import { groundY } from "../world/terrain";

const VERT = `varying vec2 vUv; varying vec3 vP; uniform float uTime;
void main(){ vUv = uv; vec3 p = position; float h = uv.y;
  p.x += sin(uTime * 0.7 + h * 5.0) * h * h * 60.0; p.z += cos(uTime * 0.55 + h * 4.0) * h * h * 50.0;
  vP = p; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0); }`;
const FRAG = `varying vec2 vUv; varying vec3 vP; uniform float uTime;
float h12(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
void main(){
  float a = vUv.x * 12.0, h = vUv.y;
  vec2 q = vec2(a + uTime * (2.4 - h * 1.2) + h * 6.0, h * 9.0 - uTime * 1.1);
  float n = vn(q) * 0.55 + vn(q * 2.3 + 7.0) * 0.3 + vn(q * 5.1) * 0.15;
  float alpha = smoothstep(0.22, 0.65, n) * (0.7 + 0.35 * (1.0 - h)) * smoothstep(0.0, 0.05, h) * (1.0 - smoothstep(0.9, 1.0, h) * 0.5);
  vec3 col = mix(vec3(0.09, 0.09, 0.1), vec3(0.5, 0.5, 0.52), n * (0.4 + h * 0.8));
  col = mix(col, vec3(0.2, 0.18, 0.16), (1.0 - h) * 0.5);
  gl_FragColor = vec4(col, alpha);
}`;

/** A rotating funnel that tracks across the city, flinging debris and tearing buildings apart. */
export class Tornado extends Calamity {
  readonly id = "tornado"; readonly name = "Tornado"; readonly icon = "T"; readonly category = "natural" as const;
  readonly blurb = "A violent funnel carves a path through the city.";
  needsEpicenter = true;
  params = [{ key: "ef", label: "Intensity", min: 2, max: 5, step: 1, value: 5, format: (v: number) => `EF${v}` }];
  private g = new THREE.Group(); private mat!: THREE.ShaderMaterial; private fun!: THREE.Mesh;
  private x = 0; private z = 0; private heading = 0; private t = 0; private R = 80; private tick = 0; private acc = 0; private accD = 0; private life = 85; private hit = new Map<number, number>();

  init() {
    this.mat = new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    this.g.visible = false; this.ctx.scene.add(this.g);
  }

  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.hit.clear();
    const e = c.epicenter ?? { x: -300, z: 300 }; this.x = e.x; this.z = e.z; this.heading = Math.random() * 6.28; const ef = this.p("ef"); this.R = 40 + 22 * ef;
    this.life = 85;
    if (this.fun) { this.g.remove(this.fun); this.fun.geometry.dispose(); }
    const H = 900, top = 90 + ef * 38;
    this.fun = new THREE.Mesh(new THREE.CylinderGeometry(top, 12 + ef * 3, H, 56, 26, true).translate(0, H / 2, 0), this.mat); this.fun.frustumCulled = false; this.fun.renderOrder = 8;
    this.g.add(this.fun); this.g.visible = true;
    c.banner(`EF${ef} TORNADO`, 3000); c.log(`EF${ef} tornado touches down`, "alert"); c.audio.start(); c.alertLevel = 2;
    c.env.stormTarget = 0.75; c.rain.amount = 0.45; c.rig.flyTo(new THREE.Vector3(this.x, 40, this.z), 1050, ((c.rig.yaw * 180) / Math.PI) | 0, 18, 4);
  }

  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    const grow = clamp(this.t / 6, 0, 1) * clamp((this.life - this.t) / 8, 0, 1);
    this.heading += Math.sin(this.t * 0.35) * dt * 0.35; const sp = 17 + this.p("ef") * 1.2;
    this.x = clamp(this.x + Math.sin(this.heading) * sp * dt, -1250, 1250); this.z = clamp(this.z - Math.cos(this.heading) * sp * dt, -300, 700);
    const gy = Math.max(0, groundY(this.x, this.z)); this.g.position.set(this.x, gy, this.z); this.g.scale.set(grow, 1, grow); this.mat.uniforms.uTime.value = this.t;
    U.uWind.value = Math.min(1, grow * 1.2); c.rig.shake = Math.max(c.rig.shake, 0.6 * grow);
    // dust skirt and flung debris
    this.acc += dt * 90 * grow; this.accD += dt * 34 * grow;
    while (this.acc >= 1) { this.acc--; const a = Math.random() * 6.28, r = this.R * (0.4 + Math.random() * 0.8);
      c.smoke.emit({ x: this.x + Math.cos(a) * r, y: gy + 4, z: this.z + Math.sin(a) * r, vx: -Math.sin(a) * 34, vy: 8 + Math.random() * 14, vz: Math.cos(a) * 34, life: 3 + Math.random() * 3, s0: 18, s1: 70 + Math.random() * 40, r: 0.4, g: 0.35, b: 0.3, a: 0.55, drag: 0.35, buoy: 2 }); }
    while (this.accD >= 1) { this.accD--; const a = Math.random() * 6.28, r = this.R * Math.random();
      c.debris.spawn(this.x + Math.cos(a) * r, gy + 3, this.z + Math.sin(a) * r, -Math.sin(a) * 40, 18 + Math.random() * 38, Math.cos(a) * 40, 0.4 + Math.random() * 1.4); }
    // structural damage
    this.tick -= dt;
    if (this.tick <= 0 && grow > 0.3) {
      this.tick = 0.25; const ef = this.p("ef");
      for (const id of c.fires.near(this.x, this.z, this.R + 40)) {
        const b = c.city.buildings[id], s = c.view.state[id]; if (s.collapse !== 0) continue;
        const r = Math.hypot(b.x - this.x, b.z - this.z), f = 1 - r / (this.R + 40); if (f <= 0) continue;
        const soft = b.h < 30 ? 1.7 : b.h < 70 ? 0.8 : 0.3, load = f * (ef / 4) * soft * 0.25 / b.capacity;
        const d = Math.min(1.1, s.damage + load); s.damage = d; c.view.setAttr(id, "aDamage", Math.min(1, d));
        if (d >= 1) c.destruction.begin(id, -(b.z - this.z), b.x - this.x, "tornado winds", "topple");
      }
    }
    if (this.t > this.life) { this.stop(); c.log("The tornado dissipates", "info"); }
  }

  stop() { this.running = false; this.g.visible = false; U.uWind.value = 0; if (this.ctx.env.stormTarget > 0) { this.ctx.env.stormTarget = 0; this.ctx.rain.amount = 0; } }
  get pos() { return { x: this.x, z: this.z, R: this.R }; }
  status() { return this.running ? `EF${this.p("ef")} · ${Math.round(this.t)} s` : "idle"; }
}
