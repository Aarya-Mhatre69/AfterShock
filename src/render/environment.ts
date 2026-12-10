import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { GLSL_COMMON, U } from "./shared";
import { clamp, smoothstep } from "../util";

const c = (h: string) => new THREE.Color(h);
type Stop = [number, THREE.Color];
const ZENITH: Stop[] = [[-0.3, c("#02040a")], [-0.1, c("#080e2c")], [0, c("#27346b")], [0.12, c("#3668b0")], [0.5, c("#2c68c0")]];
const HORIZON: Stop[] = [[-0.3, c("#060a14")], [-0.1, c("#2a2448")], [0, c("#e98a58")], [0.12, c("#e6c3a0")], [0.5, c("#b6d0e8")]];
const SUN: Stop[] = [[-0.1, c("#ff6a30")], [0.05, c("#ff9a52")], [0.25, c("#ffd9b0")], [0.6, c("#fff2e0")]];
function grad(stops: Stop[], e: number, out: THREE.Color) {
  if (e <= stops[0][0]) return out.copy(stops[0][1]);
  for (let i = 1; i < stops.length; i++) if (e <= stops[i][0]) return out.copy(stops[i - 1][1]).lerp(stops[i][1], (e - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]));
  return out.copy(stops[stops.length - 1][1]);
}

export const PRESETS = [
  { label: "Dawn", hour: 6.2 }, { label: "Noon", hour: 12.5 }, { label: "Golden", hour: 17.4 }, { label: "Night", hour: 22.5 },
];

export class Environment {
  focus = new THREE.Vector3(); private lightDir = new THREE.Vector3(0, 1, 0); hour = 14.2; private lastEnvStorm = -1; storm = 0; stormTarget = 0; drama = 0; dramaTarget = 0; flash = 0;
  readonly sky = new Sky();
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0x8fb4ff, 0x40362c, 0.5);
  readonly clouds: THREE.Mesh;
  readonly stars: THREE.Points;
  readonly moon: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private skyScene = new THREE.Scene();
  private lastEnvKey = "";
  private lastEnvT = -9;
  sinE = 0.5;
  onStrike: () => void = () => {};
  shadowSize = 4096;

  constructor(private scene: THREE.Scene, private renderer: THREE.WebGLRenderer) {
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.sky.scale.setScalar(90000);
    scene.add(this.sky);
    this.skyScene.add(new Sky()); // separate sky for the environment probe

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(4096, 4096);
    const sc = this.sun.shadow.camera; sc.left = -950; sc.right = 950; sc.top = 950; sc.bottom = -950; sc.near = 100; sc.far = 6000;
    this.sun.shadow.bias = -0.0003; this.sun.shadow.normalBias = 0.6;
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.FogExp2(0x9bb5d0, 0.0003);

    const cg = new THREE.SphereGeometry(1, 48, 24);
    const cm = new THREE.ShaderMaterial({
      uniforms: { ...U, uCover: { value: 0.35 } },
      side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `${GLSL_COMMON}
        varying vec3 vD; uniform float uCover;
        void main(){
          vec3 d = normalize(vD);
          if (d.y < 0.01) discard;
          vec2 p = d.xz / (d.y + 0.12) * 1.15 + vec2(uTime * 0.004, uTime * 0.0025);
          float n = fbm4(p * 1.3) * 0.7 + fbm4(p * 4.0 + 9.0) * 0.3;
          float cover = clamp(uCover + uStorm * 0.6, 0.0, 1.0);
          float dens = smoothstep(1.0 - cover, 1.0 - cover + 0.25, n);
          float sd = max(dot(d, uSunDir), 0.0);
          vec3 lit = mix(vec3(0.95), uSunColor * 0.7 + vec3(0.35), 0.5) * (0.55 + 0.45 * pow(sd, 3.0));
          vec3 dark = mix(vec3(0.17, 0.19, 0.23), vec3(0.75), 1.0 - uStorm);
          vec3 col = mix(lit * 0.9, dark, uStorm * (0.55 + 0.45 * fbm4(p * 2.0 + 3.0)));
          col *= mix(1.0, 0.05, uNight);          // night: clouds nearly black
          col += uFlash * vec3(0.7, 0.75, 1.0) * dens;
          float a = dens * smoothstep(0.01, 0.2, d.y) * mix(0.8, 1.0, uStorm);
          gl_FragColor = vec4(col, a);
        }`,
    });
    this.clouds = new THREE.Mesh(cg, cm); this.clouds.scale.setScalar(20000); this.clouds.frustumCulled = false; this.clouds.renderOrder = -5;
    scene.add(this.clouds);

    const sp = new Float32Array(1800 * 3);
    for (let i = 0; i < 1800; i++) { const u = Math.random() * 2 - 1, t = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u); sp[i * 3] = s * Math.cos(t); sp[i * 3 + 1] = Math.abs(u) * 0.95 + 0.04; sp[i * 3 + 2] = s * Math.sin(t); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    this.stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, depthWrite: false, fog: false }));
    this.stars.scale.setScalar(25000); this.stars.frustumCulled = false; this.stars.renderOrder = -6; scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ color: 0xdfe8ff, transparent: true, opacity: 0, fog: false, depthWrite: false }));
    this.moon.scale.setScalar(900); this.moon.renderOrder = -4; scene.add(this.moon);
    this.setHour(this.hour, true);
  }

  setShadowSize(s: number) {
    this.shadowSize = s; this.sun.shadow.mapSize.set(s, s); this.sun.shadow.map?.dispose(); (this.sun.shadow as any).map = null;
  }

  setHour(h: number, force = false) {
    this.hour = ((h % 24) + 24) % 24;
    const th = ((this.hour - 6) / 12) * Math.PI;
    const sinE = clamp(Math.sin(th) * Math.sin((62 * Math.PI) / 180), -1, 1);
    this.sinE = sinE;
    const ce = Math.sqrt(1 - sinE * sinE);
    U.uSunDir.value.set(Math.cos(th) * ce, sinE, Math.sin(th) * ce * 0.85).normalize();
    U.uMoonDir.value.set(-U.uSunDir.value.x * 0.7 + 0.25, Math.max(0.4, -sinE * 0.9 + 0.1), -U.uSunDir.value.z * 0.7).normalize();
    this.applyLook(force);
  }

  private applyLook(force = false) {
    const e = this.sinE, st = this.storm;
    const night = 0; // day-only: no night cycle
    U.uNight.value = night;
    grad(SUN, e, U.uSunColor.value).multiplyScalar(smoothstep(-0.06, 0.08, e) * 1.4);
    grad(ZENITH, e, U.uZenith.value); grad(HORIZON, e, U.uHorizon.value);
    const gray = new THREE.Color(0.26, 0.28, 0.32).multiplyScalar(0.25 + 0.75 * (1 - night));
    U.uZenith.value.lerp(gray, st * 0.85); U.uHorizon.value.lerp(gray.clone().multiplyScalar(1.3), st * 0.85);
    U.uFogColor.value.copy(U.uHorizon.value).lerp(U.uZenith.value, 0.12);
    U.uFogDensity.value = 0.00018 + st * 0.0006;
    (this.scene.fog as THREE.FogExp2).color.copy(U.uFogColor.value); (this.scene.fog as THREE.FogExp2).density = U.uFogDensity.value;
    U.uStorm.value = st;

    const sunUp = smoothstep(-0.03, 0.12, e);
    const sunDir = U.uSunDir.value, moonDir = U.uMoonDir.value;
    const useSun = sunUp > 0.02;
    this.lightDir.copy(useSun ? sunDir : moonDir).normalize(); this.sun.position.copy(this.lightDir).multiplyScalar(2500);
    this.sun.color.copy(useSun ? U.uSunColor.value.clone().multiplyScalar(1 / 1.4).lerp(new THREE.Color(0.7, 0.72, 0.78), st * 0.6) : new THREE.Color(0.55, 0.65, 1.0));
    this.sun.intensity = useSun ? 3.2 * sunUp * (1 - 0.78 * st) : 0.35 * night * (1 - 0.5 * st);
    this.hemi.color.copy(U.uZenith.value).lerp(new THREE.Color(1, 1, 1), 0.35); this.hemi.groundColor.set(0x3a342c);
    this.hemi.intensity = 0.15 + 0.5 * (1 - night) + st * 0.15 + this.flash * 2;
    this.scene.environmentIntensity = (0.12 + 0.5 * (1 - night)) * (1 - 0.35 * st) + this.flash * 0.6;
    this.renderer.toneMappingExposure = 0.72 + this.flash * 0.5;

    const sky = this.sky.material.uniforms;
    sky.turbidity.value = 3 + st * 14 + this.drama * 3; sky.rayleigh.value = 1.2 + (1 - Math.abs(e)) * 1.4 - st * 0.6;
    sky.mieCoefficient.value = 0.005 + st * 0.02 + this.drama * 0.004; sky.mieDirectionalG.value = 0.8;
    sky.sunPosition.value.copy(sunDir);
    (this.clouds.material as THREE.ShaderMaterial).uniforms.uCover.value = 0.32;

    const key = `${(Math.round(st * 4) / 4).toFixed(2)}`;
    if (force || (key !== this.lastEnvKey && performance.now() - this.lastEnvT > 1500)) this.refreshEnv(key);
  }

  private refreshEnv(key: string) {
    this.lastEnvKey = key; this.lastEnvT = performance.now();
    const s = (this.skyScene.children[0] as Sky); s.scale.setScalar(90000);
    for (const k of ["turbidity", "rayleigh", "mieCoefficient", "mieDirectionalG"]) (s.material.uniforms as any)[k].value = (this.sky.material.uniforms as any)[k].value;
    s.material.uniforms.sunPosition.value.copy(U.uSunDir.value);
    this.envRT?.dispose();
    this.envRT = this.pmrem.fromScene(this.skyScene, 0, 1, 1e6);
    this.scene.environment = this.envRT.texture;
  }

  update(dt: number, _timeScale = 0) {
    U.uTime.value += dt;
    // the shadow map follows the camera focus (snapped to whole metres of texel so shadows do not shimmer), doubling shadow detail for the same cost
    { const q = 12, fx = Math.round(this.focus.x / q) * q, fz = Math.round(this.focus.z / q) * q; this.sun.target.position.set(fx, 0, fz); this.sun.position.set(fx, 0, fz).addScaledVector(this.lightDir, 2500); this.sun.target.updateMatrixWorld(); }
    const k = 1 - Math.exp(-dt * 0.8);
    const pd = this.drama; this.drama += (this.dramaTarget - this.drama) * (1 - Math.exp(-dt * 0.5));
    const prev = this.storm; this.storm += (this.stormTarget - this.storm) * k;
    // lightning
    if (this.storm > 0.55 && Math.random() < dt * 0.25 * this.storm) { this.flash = 1; this.onStrike(); }
    const pf = this.flash; this.flash = Math.max(0, this.flash - dt * 3.2);
    if (this.flash > 0.5 && Math.random() < dt * 8) this.flash = Math.min(1, this.flash + 0.4);
    U.uFlash.value = this.flash;
    if (Math.abs(this.storm - prev) > 0.0005 || Math.abs(this.drama - pd) > 0.0005 || pf !== this.flash) this.applyLook();
  }
}
