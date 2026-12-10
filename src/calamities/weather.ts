import * as THREE from "three";
import { Calamity } from "./base";
import { U } from "../render/shared";
import { groundY } from "../world/terrain";
import { clamp } from "../util";
import type { Ctx } from "../core";

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gy = (x: number, z: number) => Math.max(0, groundY(clamp(x, -2600, 2600), clamp(z, -2600, 2600)));

/** screen-space tint used by heat haze and whiteout */
function overlay(id: string, css: string) {
  let el = document.getElementById(id) as HTMLDivElement | null;
  if (!el) { el = document.createElement("div"); el.id = id; el.style.cssText = `position:fixed;inset:0;pointer-events:none;opacity:0;z-index:3;transition:opacity .4s linear;${css}`; document.body.appendChild(el); }
  return el;
}

/** Spiral cloud texture for the cyclone's rain bands. */
function spiralTexture() {
  const s = 512, cv = document.createElement("canvas"); cv.width = cv.height = s; const g = cv.getContext("2d")!; g.translate(s / 2, s / 2);
  for (let arm = 0; arm < 4; arm++) for (let i = 0; i < 520; i++) {
    const t = i / 520, a = arm * Math.PI / 2 + t * 5.2, r = 34 + t * 214, w = 4 + t * 26;
    const gr = g.createRadialGradient(Math.cos(a) * r, Math.sin(a) * r, 0, Math.cos(a) * r, Math.sin(a) * r, w * 2.2); gr.addColorStop(0, `rgba(235,240,248,${0.16 * (1 - t * 0.55)})`); gr.addColorStop(1, "rgba(235,240,248,0)");
    g.fillStyle = gr; g.fillRect(Math.cos(a) * r - w * 2.2, Math.sin(a) * r - w * 2.2, w * 4.4, w * 4.4);
  }
  const eye = g.createRadialGradient(0, 0, 18, 0, 0, 46); eye.addColorStop(0, "rgba(0,0,0,1)"); eye.addColorStop(1, "rgba(0,0,0,0)"); g.globalCompositeOperation = "destination-out"; g.fillStyle = eye; g.fillRect(-60, -60, 120, 120);
  const fade = g.createRadialGradient(0, 0, 150, 0, 0, 256); fade.addColorStop(0, "rgba(0,0,0,0)"); fade.addColorStop(1, "rgba(0,0,0,1)"); g.fillStyle = fade; g.fillRect(-s / 2, -s / 2, s, s);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; return tex;
}

/** Tropical cyclone: a moving eye with spiral rain bands, wind damage, surge rain and power loss. */
export class Cyclone extends Calamity {
  readonly id = "cyclone"; readonly name = "Cyclone"; readonly icon = "C"; readonly category = "natural" as const; hue = 205;
  readonly blurb = "A cyclone makes landfall from the sea and tracks inland. Violent winds in the eyewall, rain bands, outages and a calm eye.";
  needsEpicenter = false;
  params = [
    { key: "cat", label: "Category", min: 1, max: 5, step: 1, value: 3, format: (v: number) => `Cat ${v}` },
    { key: "speed", label: "Track speed", min: 0.5, max: 2, step: 0.1, value: 1, format: (v: number) => `${v.toFixed(1)}x` },
  ];
  private g = new THREE.Group(); private mesh: THREE.Mesh; private t = 0; private x = 0; private z = 0; private dx = 0; private dz = -1; private tick = 0; private lt = 0; private pw = 0;
  constructor(ctx: Ctx) {
    super(ctx);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: spiralTexture(), transparent: true, depthWrite: false, fog: false, opacity: 0.85 }));
    this.mesh.position.y = 520; this.g.add(this.mesh); this.g.visible = false; ctx.scene.add(this.g);
  }
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.elapsed = 0; this.g.visible = true;
    const a = rnd(-0.5, 0.5); this.x = rnd(-100, 500); this.z = 1500; this.dx = Math.sin(a) * 0.5; this.dz = -Math.cos(a) * 0.9;
    c.banner("CYCLONE LANDFALL", 3200); c.log("A cyclone is crossing the coast. Take shelter away from windows", "alert"); c.alertLevel = Math.max(c.alertLevel, 3); c.audio.start();
    c.rig.flyTo(new THREE.Vector3(this.x, 60, this.z - 500), 1500, ((c.rig.yaw * 180) / Math.PI) | 0, 20, 4);
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx; this.t += dt; this.elapsed = this.t;
    const cat = this.p("cat"), sp = this.p("speed"), v = 15 * sp; this.x += this.dx * v * dt; this.z += this.dz * v * dt;
    const eye = 80 + cat * 8, wind = 520 + cat * 90; this.hazard = { x: this.x, z: this.z, r: wind };
    this.mesh.position.set(this.x, 520, this.z); this.mesh.rotation.y -= dt * 0.35;
    const camD = Math.hypot(c.camera.position.x - this.x, c.camera.position.z - this.z), near = clamp(1 - camD / (wind * 1.4), 0, 1), inEye = camD < eye * 1.1;
    c.env.stormTarget = inEye ? 0.2 : 0.55 + 0.45 * near; c.rain.amount = inEye ? 0.05 : 0.35 + 0.6 * near; U.uWind.value = inEye ? 0.1 : 0.4 + 0.6 * near * (cat / 5); U.uWet.value = 1;
    c.audio.rumble(0.12 + 0.2 * near);
    this.lt -= dt; if (this.lt <= 0 && near > 0.15 && !inEye) { this.lt = rnd(1.5, 5) / (0.4 + near); c.lightning.strike(this.x + rnd(-wind, wind) * 0.7, this.z + rnd(-wind, wind) * 0.7); c.audio.thunder(0.35); }
    // storm-surge rain feeds the flood sim while the cyclone is close to the coast
    c.flood.rain = Math.max(c.flood.rain, 0.00006 * cat * (this.z > 300 ? 1 : 0.4));
    // wind damage: peaks at the eyewall, falls off outward, quiet inside the eye
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.4;
      for (const id of c.fires.near(this.x, this.z, wind)) {
        const b = c.city.buildings[id], s = c.view.state[id]; if (s.collapse !== 0) continue;
        const r = Math.hypot(b.x - this.x, b.z - this.z), f = Math.exp(-(((r - eye * 1.4) / (wind * 0.45)) ** 2)) * (r < eye * 0.6 ? 0.1 : 1);
        const soft = b.h < 30 ? 1.5 : b.h < 70 ? 0.8 : 0.35, load = f * (cat / 5) * soft * 0.2 / b.capacity;
        if (load < 0.002) continue; const d = Math.min(1.1, s.damage + load); s.damage = d; c.view.setAttr(id, "aDamage", Math.min(1, d));
        if (d >= 1) c.destruction.begin(id, -(b.z - this.z), b.x - this.x, "cyclone winds", "topple");
      }
      this.pw -= 0.4; if (this.pw <= 0 && c.sys.grid) { this.pw = rnd(5, 9); const a = rnd(0, 6.28), r = rnd(0, wind * 0.7); c.sys.grid.trigger(this.x + Math.cos(a) * r, this.z + Math.sin(a) * r, rnd(260, 480), 40, "cyclone winds downed power lines", rnd(60, 140)); }
    }
    if (this.z < -1500 || this.t > 240) { this.stop(); c.log("The cyclone weakens inland", "info"); }
  }
  stop() { this.running = false; this.g.visible = false; this.hazard = null; const c = this.ctx; c.env.stormTarget = 0; c.rain.amount = 0; U.uWind.value = 0; }
  status() { return this.running ? `eye ${Math.round(this.z)} m` : "idle"; }
}

/** Heatwave: overloaded grid, spontaneous fires, shimmering haze. */
export class Heatwave extends Calamity {
  readonly id = "heatwave"; readonly name = "Heatwave"; readonly icon = "H"; readonly category = "natural" as const; hue = 28;
  readonly blurb = "Record temperatures. Air-conditioning demand overloads the grid and dry fabric starts fires across the dense districts.";
  needsEpicenter = false;
  params = [{ key: "sev", label: "Severity", min: 1, max: 5, step: 1, value: 3, format: (v: number) => `${v}/5` }];
  private t = 0; private fireT = 0; private gridT = 0; private el: HTMLDivElement | null = null;
  init() { this.el = overlay("fx-heat", "background:radial-gradient(ellipse at 50% 40%,rgba(255,170,70,.22),rgba(255,90,20,.38));mix-blend-mode:multiply;"); }
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.elapsed = 0; this.fireT = 4; this.gridT = 6;
    c.banner("HEATWAVE", 3000); c.log("Extreme heat warning: grid strain and fire risk", "alert"); c.alertLevel = Math.max(c.alertLevel, 2); c.audio.start();
    this.el?.style.setProperty("opacity", String(0.35 + 0.1 * this.p("sev")));
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx, sev = this.p("sev"); this.t += dt; this.elapsed = this.t; c.audio.rumble(0.05);
    this.fireT -= dt; if (this.fireT <= 0) { this.fireT = rnd(3, 7) / sev; const b = c.city.buildings[Math.floor(Math.random() * c.city.buildings.length)]; if (b && b.zone !== "low") c.fires.ignite(b.id); }
    this.gridT -= dt; if (this.gridT <= 0 && c.sys.grid) { this.gridT = rnd(9, 16) / (0.5 + sev * 0.35); c.sys.grid.trigger(rnd(-500, 700), rnd(-100, 520), rnd(260, 420), 30, "heatwave demand overloaded the grid", rnd(50, 110)); }
    if (this.t > 90 + sev * 20) { this.stop(); c.log("Temperatures ease and the grid recovers", "info"); }
  }
  stop() { this.running = false; this.el?.style.setProperty("opacity", "0"); }
}

/** Blizzard: heavy snow, whiteout, traffic stops and ice-loaded power lines. */
export class Blizzard extends Calamity {
  readonly id = "blizzard"; readonly name = "Blizzard"; readonly icon = "B"; readonly category = "natural" as const; hue = 195;
  readonly blurb = "A whiteout storm. Roads stop, ice brings down power lines and visibility collapses.";
  needsEpicenter = false;
  params = [{ key: "int", label: "Intensity", min: 1, max: 5, step: 1, value: 3, format: (v: number) => `${v}/5` }];
  private pts: THREE.Points; private mat: THREE.ShaderMaterial; private t = 0; private gridT = 0; private el: HTMLDivElement | null = null;
  constructor(ctx: Ctx) {
    super(ctx); const n = 9000, pos = new Float32Array(n * 3); for (let i = 0; i < n * 3; i++) pos[i] = Math.random();
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uT: { value: 0 }, uCam: { value: new THREE.Vector3() }, uA: { value: 0 }, uWind: { value: 0 } },
      vertexShader: `uniform float uT, uA, uWind; uniform vec3 uCam; varying float vA; void main(){ vec3 box = vec3(420.0, 260.0, 420.0); vec3 p = position * box; p.y -= uT * (16.0 + position.x * 14.0); p.x += uT * uWind * (20.0 + position.z * 18.0) + sin(uT * 0.9 + position.y * 40.0) * 3.0; p = mod(p - uCam + box * 0.5, box) - box * 0.5 + uCam; vec4 mv = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(520.0 / -mv.z, 2.6, 10.0); vA = uA * (1.0 - smoothstep(60.0, 230.0, length(p - uCam))); }`,
      fragmentShader: `varying float vA; void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(0.96, 0.98, 1.0), min(1.0, vA * 1.5) * (1.0 - d * 1.4)); }` });
    this.pts = new THREE.Points(geo, this.mat); this.pts.frustumCulled = false; this.pts.visible = false; ctx.scene.add(this.pts);
  }
  init() { this.el = overlay("fx-white", "background:radial-gradient(ellipse at center,rgba(235,242,250,.35),rgba(225,235,246,.7));"); }
  start() {
    const c = this.ctx; this.stop(); this.running = true; this.t = 0; this.elapsed = 0; this.gridT = 5; this.pts.visible = true; c.traffic.freeze(true);
    c.banner("BLIZZARD", 3000); c.log("Whiteout conditions: roads closed, stay indoors", "alert"); c.alertLevel = Math.max(c.alertLevel, 2); c.audio.start();
  }
  update(dt: number) {
    if (!this.running) return; const c = this.ctx, k = this.p("int"); this.t += dt; this.elapsed = this.t;
    const ramp = clamp(this.t / 8, 0, 1) * clamp((95 + k * 15 - this.t) / 10, 0, 1);
    this.mat.uniforms.uT.value = this.t; this.mat.uniforms.uCam.value.copy(c.camera.position); this.mat.uniforms.uA.value = ramp * (0.55 + 0.08 * k); this.mat.uniforms.uWind.value = 0.4 + 0.2 * k;
    c.env.stormTarget = 0.45 * ramp; U.uWind.value = (0.3 + 0.12 * k) * ramp; c.audio.rumble(0.08 * ramp);
    this.el?.style.setProperty("opacity", String(ramp * (0.25 + 0.1 * k)));
    this.gridT -= dt; if (this.gridT <= 0 && c.sys.grid) { this.gridT = rnd(10, 18) / (0.5 + k * 0.3); c.sys.grid.trigger(rnd(-600, 800), rnd(-200, 520), rnd(240, 400), 28, "ice-loaded lines brought down power", rnd(70, 140)); }
    if (this.t > 95 + k * 15) { this.stop(); c.log("The storm passes; crews begin clearing roads", "info"); }
  }
  stop() { this.running = false; this.pts.visible = false; this.el?.style.setProperty("opacity", "0"); const c = this.ctx; c.traffic.freeze(false); c.env.stormTarget = 0; U.uWind.value = 0; }
}
