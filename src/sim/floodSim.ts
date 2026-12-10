import * as THREE from "three";
import { CELL, HALF, SIM_N } from "../config";
import type { CityData } from "../world/cityGen";
import { HG, terrainHeight, riverX } from "../world/terrain";
import { GLSL_COMMON, U } from "../render/shared";
import { clamp } from "../util";

const G = 9.81;
const N = SIM_N;

/**
 * Shallow-water solver (staggered-edge discharge, "virtual pipes" style) on a 12 m grid.
 * Buildings enter as an urban porosity model: they raise the bed and throttle flow between cells.
 */
export class FloodSim {
  readonly ground = new Float32Array(N * N);   // terrain only
  readonly bed = new Float32Array(N * N);      // terrain + building mass
  readonly d = new Float32Array(N * N);        // water depth
  readonly qx = new Float32Array(N * N);       // discharge i -> i+1 (m2/s)
  readonly qz = new Float32Array(N * N);       // discharge j -> j+1
  readonly cov = new Float32Array(N * N);      // building coverage 0..1
  private por = new Float32Array(N * N);
  private scale = new Float32Array(N * N);
  time = 0; rain = 0; inflow = 0; drain = 0;
  etaFn: ((t: number) => number) | null = null;
  baseLevel = 0;
  readonly group = new THREE.Group();
  private posAttr: THREE.BufferAttribute; private depthAttr: THREE.BufferAttribute; private speedAttr: THREE.BufferAttribute;
  private tex: THREE.DataTexture; private texData = new Uint16Array(N * N * 2);
  private etaTex: THREE.DataTexture; private etaData = new Uint16Array(256);
  private oceanMat: THREE.ShaderMaterial; private simMat: THREE.ShaderMaterial;
  private riverCells: number[] = [];
  active = false; timeScale = 8; private acc = 0;

  constructor(city: CityData) {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) this.ground[j * N + i] = terrainHeight(-HALF + (i + 0.5) * CELL, -HALF + (j + 0.5) * CELL);
    for (const b of city.buildings) {
      const x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
      const i0 = Math.max(0, Math.floor((x0 + HALF) / CELL)), i1 = Math.min(N - 1, Math.floor((x1 + HALF) / CELL));
      const j0 = Math.max(0, Math.floor((z0 + HALF) / CELL)), j1 = Math.min(N - 1, Math.floor((z1 + HALF) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const cx = -HALF + i * CELL, cz = -HALF + j * CELL;
        const ox = Math.max(0, Math.min(x1, cx + CELL) - Math.max(x0, cx)), oz = Math.max(0, Math.min(z1, cz + CELL) - Math.max(z0, cz));
        this.cov[j * N + i] += (ox * oz) / (CELL * CELL);
      }
    }
    for (let k = 0; k < N * N; k++) { const c = Math.min(1, this.cov[k]); this.cov[k] = c; this.bed[k] = this.ground[k] + c * 5; this.por[k] = 1 - 0.9 * c; }
    const rj = 2; for (let k = -2; k <= 2; k++) { const i = Math.round((riverX(-HALF + 20) + HALF) / CELL) + k; this.riverCells.push(rj * N + clamp(i, 0, N - 1)); }
    this.reset();

    // ---- mesh ----
    const pos = new Float32Array(N * N * 3), dep = new Float32Array(N * N), spd = new Float32Array(N * N), gr = new Float32Array(N * N);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; pos[k * 3] = -HALF + (i + 0.5) * CELL; pos[k * 3 + 1] = this.ground[k] - 0.5; pos[k * 3 + 2] = -HALF + (j + 0.5) * CELL; gr[k] = this.ground[k]; }
    const idx = new Uint32Array((N - 1) * (N - 1) * 6); let q = 0;
    for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) { const a = j * N + i, b = a + 1, c = a + N, e = c + 1; idx[q++] = a; idx[q++] = c; idx[q++] = b; idx[q++] = b; idx[q++] = c; idx[q++] = e; }
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.depthAttr = new THREE.BufferAttribute(dep, 1).setUsage(THREE.DynamicDrawUsage);
    this.speedAttr = new THREE.BufferAttribute(spd, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute("position", this.posAttr); geo.setAttribute("aDepth", this.depthAttr); geo.setAttribute("aSpeed", this.speedAttr); geo.setAttribute("aGround", new THREE.BufferAttribute(gr, 1));
    geo.setIndex(new THREE.BufferAttribute(idx, 1)); geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 2000);

    this.tex = new THREE.DataTexture(this.texData, N, N, THREE.RGFormat, THREE.HalfFloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.wrapS = this.tex.wrapT = THREE.ClampToEdgeWrapping; this.tex.needsUpdate = true;
    U.uFloodTex.value = this.tex;
    this.etaTex = new THREE.DataTexture(this.etaData, 256, 1, THREE.RedFormat, THREE.HalfFloatType);
    this.etaTex.minFilter = this.etaTex.magFilter = THREE.LinearFilter; this.etaTex.needsUpdate = true;
    // terrain height texture for ocean shore shading
    const hd = new Uint16Array(HG.data.length); for (let i = 0; i < hd.length; i++) hd[i] = THREE.DataUtils.toHalfFloat(HG.data[i]);
    const hTex = new THREE.DataTexture(hd, HG.n + 1, HG.n + 1, THREE.RedFormat, THREE.HalfFloatType); hTex.minFilter = hTex.magFilter = THREE.LinearFilter; hTex.needsUpdate = true;

    const common = { ...U, uEta: { value: this.etaTex }, uEtaInfo: { value: new THREE.Vector4(0, 0, 14, HALF) }, uHeightTex: { value: hTex } };
    this.simMat = makeWaterMaterial(false, common);
    this.oceanMat = makeWaterMaterial(true, common);
    const sim = new THREE.Mesh(geo, this.simMat); sim.frustumCulled = false; sim.renderOrder = 6;
    const og = new THREE.PlaneGeometry(90000, 90000, 360, 360); og.rotateX(-Math.PI / 2);
    const ocean = new THREE.Mesh(og, this.oceanMat); ocean.position.y = -0.06; ocean.frustumCulled = false; ocean.renderOrder = 5;
    this.group.add(ocean, sim);
  }

  reset() {
    this.d.fill(0); this.qx.fill(0); this.qz.fill(0); this.time = 0; this.rain = 0; this.inflow = 0; this.drain = 0; this.etaFn = null; this.active = false;
    for (let k = 0; k < N * N; k++) this.d[k] = Math.max(0, this.baseLevel - this.ground[k]);
  }

  private eta(x: number) { void x; return this.etaFn ? this.etaFn(this.time) : this.baseLevel; }

  step(dt: number) {
    const d = this.d, bed = this.bed, qx = this.qx, qz = this.qz, por = this.por, sc = this.scale, gnd = this.ground;
    const L = CELL, eta = this.eta(0);
    // boundary forcing: southern sea band
    for (let j = N - 3; j < N; j++) for (let i = 0; i < N; i++) { const k = j * N + i; d[k] = Math.max(0, eta - gnd[k]); }
    // rain, drains, inflow
    if (this.rain > 0 || this.drain > 0) {
      const r = this.rain * dt, dr = this.drain * dt;
      for (let k = 0; k < N * N; k++) { if (gnd[k] > 0.4) { let v = d[k] + r * (1 - 0.5 * this.cov[k]); if (v < 0.12 && dr > 0) v = Math.max(0, v - dr); d[k] = v; } }
    }
    if (this.inflow > 0) for (const k of this.riverCells) d[k] += (this.inflow * dt) / (L * L * this.riverCells.length);
    // discharges
    const fr = 0.035; // Manning-like friction
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, hC = bed[k] + d[k];
      if (i < N - 1) {
        const r = k + 1, hR = bed[r] + d[r];
        if (d[k] < 1e-4 && d[r] < 1e-4) qx[k] = 0;
        else {
          const dEff = Math.max(0, Math.max(hC, hR) - Math.max(bed[k], bed[r]));
          if (dEff < 1e-3) qx[k] = 0;
          else { const p = Math.min(por[k], por[r]); let q = qx[k] + (dt * G * dEff * (hC - hR) * p) / L; q /= 1 + (dt * fr * G * Math.abs(q)) / (dEff * Math.sqrt(dEff) + 0.02) / (0.3 + p); qx[k] = q * 0.9995; }
        }
      } else qx[k] = 0;
      if (j < N - 1) {
        const r = k + N, hR = bed[r] + d[r];
        if (d[k] < 1e-4 && d[r] < 1e-4) qz[k] = 0;
        else {
          const dEff = Math.max(0, Math.max(hC, hR) - Math.max(bed[k], bed[r]));
          if (dEff < 1e-3) qz[k] = 0;
          else { const p = Math.min(por[k], por[r]); let q = qz[k] + (dt * G * dEff * (hC - hR) * p) / L; q /= 1 + (dt * fr * G * Math.abs(q)) / (dEff * Math.sqrt(dEff) + 0.02) / (0.3 + p); qz[k] = q * 0.9995; }
        }
      } else qz[k] = 0;
    }
    // outflow limiter
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      let out = Math.max(0, qx[k]) + Math.max(0, qz[k]);
      if (i > 0) out += Math.max(0, -qx[k - 1]); if (j > 0) out += Math.max(0, -qz[k - N]);
      const v = (out * dt) / L; sc[k] = v > d[k] ? d[k] / v : 1;
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      if (i < N - 1) qx[k] *= qx[k] > 0 ? sc[k] : sc[k + 1];
      if (j < N - 1) qz[k] *= qz[k] > 0 ? sc[k] : sc[k + N];
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; let dv = -qx[k] - qz[k];
      if (i > 0) dv += qx[k - 1]; if (j > 0) dv += qz[k - N];
      d[k] = Math.max(0, d[k] + (dt * dv) / L);
    }
    // open boundaries drain land water out of the domain
    for (let j = 0; j < N - 3; j++) { d[j * N] = 0; d[j * N + N - 1] = 0; }
    for (let i = 0; i < N; i++) { if (gnd[i] > 0) d[i] = 0; }
    this.time += dt;
  }

  /** advance by wall-clock dt with time compression; adapts to frame budget */
  advance(dtWall: number) {
    if (!this.active) return;
    this.acc += Math.min(dtWall, 0.05) * this.timeScale;
    let n = 0; const t0 = performance.now();
    while (this.acc >= 0.25 && n < 10) { this.step(0.25); this.acc -= 0.25; n++; if (performance.now() - t0 > 14) break; }
    if (this.acc > 1) this.acc = 0;
    this.updateGpu(dtWall);
  }

  private etaWindow = 640;
  /** push mesh, flood texture and eta lookahead to the GPU */
  updateGpu(dtWall: number) {
    void dtWall;
    const pos = this.posAttr.array as Float32Array, dep = this.depthAttr.array as Float32Array, spd = this.speedAttr.array as Float32Array;
    const t = this.texData, d = this.d, gnd = this.ground;
    let any = false;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i, w = d[k];
      if (w > 0.012) {
        any = true; pos[k * 3 + 1] = gnd[k] + w; dep[k] = w;
        const u = (i > 0 ? this.qx[k - 1] : 0) + this.qx[k], v = (j > 0 ? this.qz[k - N] : 0) + this.qz[k];
        spd[k] = Math.hypot(u, v) * 0.5 / Math.max(w, 0.15);
        t[k * 2] = THREE.DataUtils.toHalfFloat(w); t[k * 2 + 1] = THREE.DataUtils.toHalfFloat(gnd[k] + w);
      } else { pos[k * 3 + 1] = gnd[k] - 0.4; dep[k] = 0; spd[k] = 0; t[k * 2] = 0; t[k * 2 + 1] = THREE.DataUtils.toHalfFloat(-1000); }
    }
    void any;
    this.posAttr.needsUpdate = this.depthAttr.needsUpdate = this.speedAttr.needsUpdate = true; this.tex.needsUpdate = true;
    U.uFloodInfo.value.set(-HALF, -HALF, WORLD_SPAN, 1);
    const info = this.oceanMat.uniforms.uEtaInfo.value as THREE.Vector4;
    if (this.etaFn) {
      for (let s = 0; s < 256; s++) this.etaData[s] = THREE.DataUtils.toHalfFloat(this.etaFn(this.time + (s / 255) * this.etaWindow) - this.baseLevel);
      this.etaTex.needsUpdate = true; info.set(1, this.time, 14, HALF);
    } else info.set(0, this.time, 14, HALF);
    this.oceanMat.uniforms.uEtaWin.value = this.etaWindow;
  }

  depthAt(x: number, z: number) {
    const fx = (x + HALF) / CELL - 0.5, fz = (z + HALF) / CELL - 0.5;
    const i = clamp(Math.floor(fx), 0, N - 2), j = clamp(Math.floor(fz), 0, N - 2), u = clamp(fx - i, 0, 1), v = clamp(fz - j, 0, 1), d = this.d, k = j * N + i;
    return (d[k] * (1 - u) + d[k + 1] * u) * (1 - v) + (d[k + N] * (1 - u) + d[k + N + 1] * u) * v;
  }
  flowAt(x: number, z: number, out: THREE.Vector2) {
    const i = clamp(Math.floor((x + HALF) / CELL), 1, N - 2), j = clamp(Math.floor((z + HALF) / CELL), 1, N - 2), k = j * N + i, w = Math.max(this.d[k], 0.2);
    return out.set(((this.qx[k - 1] + this.qx[k]) * 0.5) / w, ((this.qz[k - N] + this.qz[k]) * 0.5) / w);
  }
  stats() {
    let area = 0, vol = 0, max = 0;
    for (let k = 0; k < N * N; k++) if (this.ground[k] > 0.6) { const w = this.d[k]; if (w > 0.1) { area += CELL * CELL; if (w > max) max = w; } vol += w * CELL * CELL; }
    return { area: area / 1e6, maxDepth: max, volume: vol };
  }
}

const WORLD_SPAN = HALF * 2;

function makeWaterMaterial(ocean: boolean, uniforms: Record<string, THREE.IUniform>) {
  return new THREE.ShaderMaterial({
    uniforms: { ...uniforms, uEtaWin: { value: 640 } },
    defines: ocean ? { OCEAN: 1 } : {},
    transparent: true, depthWrite: false, fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vW; varying float vDepth; varying float vSpeed; varying float vGround;
      #ifdef OCEAN
      uniform sampler2D uEta; uniform vec4 uEtaInfo; uniform float uEtaWin;
      #else
      attribute float aDepth; attribute float aSpeed; attribute float aGround;
      #endif
      void main(){
        vec3 p = position;
        #ifdef OCEAN
        { float s = max(0.0, p.z - uEtaInfo.w) / uEtaInfo.z; p.y += texture2D(uEta, vec2(clamp(s / uEtaWin, 0.0, 1.0), 0.5)).r * uEtaInfo.x;
          // keep far ocean from displacing inland of the domain edge
        }
        vDepth = 12.0; vSpeed = 0.0; vGround = -5.0;
        #else
        vDepth = aDepth; vSpeed = aSpeed; vGround = aGround;
        #endif
        vec4 w = modelMatrix * vec4(p, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      ${GLSL_COMMON}
      varying vec3 vW; varying float vDepth; varying float vSpeed; varying float vGround;
      #ifdef OCEAN
      uniform sampler2D uHeightTex;
      #endif
      vec3 waveN(vec2 p, float dist, float amp){
        float t = uTime; vec2 g = vec2(0.0); float fade = exp(-dist / 3500.0) * amp;
        g += vec2(0.8, 0.6) * cos(dot(vec2(0.8, 0.6), p) * 0.16 + t * 0.9) * 0.12;
        g += vec2(-0.5, 0.86) * cos(dot(vec2(-0.5, 0.86), p) * 0.33 + t * 1.3) * 0.09;
        float ff = exp(-dist / 450.0);
        g += vec2(0.2, -0.98) * cos(dot(vec2(0.2, -0.98), p) * 0.9 + t * 2.0) * 0.06 * ff;
        g += (vec2(vnoise(p * 0.7 + t * 0.6), vnoise(p * 0.7 - t * 0.5 + 17.0)) - 0.5) * 0.22 * (0.3 + 0.7 * ff);
        g += (vec2(vnoise(p * 2.3 + t * 1.1), vnoise(p * 2.3 - t * 0.9 + 9.0)) - 0.5) * 0.10 * ff;
        return normalize(vec3(-g.x * fade, 1.0, -g.y * fade));
      }
      void main(){
        vec3 V = cameraPosition - vW; float dist = length(V); V /= dist;
        float depth = vDepth;
        #ifdef OCEAN
        {
          vec2 uv = (vW.xz - vec2(-1320.0)) / 2640.0;
          if (uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) depth = max(-texture2D(uHeightTex, uv).r, 0.0);
          else depth = 14.0;
        }
        #endif
        float mud = smoothstep(-0.3, 1.3, vGround);                       // floodwater over land is silty
        float rough = 1.0 + vSpeed * 0.6 + uStorm * 1.2;
        vec3 N = waveN(vW.xz, dist, mix(1.0, 0.45, mud) * rough);
        // flow ripples
        N = normalize(N + vec3((vnoise(vW.xz * 0.8 + uTime * vSpeed * 0.8) - 0.5) * 0.2 * min(vSpeed, 3.0), 0.0, (vnoise(vW.xz * 0.8 - uTime * vSpeed * 0.6 + 4.0) - 0.5) * 0.2 * min(vSpeed, 3.0)));
        float cosv = clamp(dot(N, V), 0.0, 1.0);
        float F = 0.02 + 0.98 * pow(1.0 - cosv, 5.0);
        vec3 R = reflect(-V, N); R.y = abs(R.y);
        vec3 refl = skyColor(R) + uFlash * vec3(0.5, 0.55, 0.7);
        vec3 light = (uZenith * 0.6 + uSunColor * 0.22 + vec3(0.05)) * (1.0 - uNight * 0.7) + vec3(0.02, 0.03, 0.05) * uNight;
        vec3 shallow = mix(vec3(0.10, 0.34, 0.32), vec3(0.34, 0.25, 0.14), mud);
        vec3 deep = mix(vec3(0.008, 0.05, 0.085), vec3(0.17, 0.12, 0.07), mud);
        vec3 body = mix(shallow, deep, 1.0 - exp(-depth * mix(0.2, 0.9, mud))) * light;
        vec3 col = mix(body, refl, F);
        col += uSunColor * pow(max(dot(R, uSunDir), 0.0), 380.0) * 3.0 * (1.0 - uStorm) + vec3(0.7, 0.8, 1.0) * pow(max(dot(R, uMoonDir), 0.0), 500.0) * 3.0 * uNight;
        // foam: shoreline, fast flow, breaking waves
        float nz = vnoise(vW.xz * 0.55 + vec2(uTime * 0.3, -uTime * 0.2));
        float edge = depth + (nz - 0.5) * 0.5;
        float foam = (1.0 - smoothstep(0.0, 0.6, edge)) * smoothstep(0.2, 0.65, vnoise(vW.xz * 1.6 + uTime * 0.4));
        foam += smoothstep(1.6, 4.5, vSpeed) * smoothstep(0.3, 0.7, vnoise(vW.xz * 1.2 - uTime * 0.7)) * 0.9;
        #ifdef OCEAN
        foam = foam * smoothstep(8.0, 1.0, depth) * 0.9;
        #endif
        foam = clamp(foam, 0.0, 1.0) * step(0.02, depth);
        vec3 foamC = vec3(0.9, 0.93, 0.95) * (uZenith * 0.6 + uSunColor * 0.3 + vec3(0.08)) * (1.0 - uNight * 0.75) + vec3(0.04) * uNight;
        col = mix(col, foamC, foam);
        float alpha = clamp(1.0 - exp(-depth * mix(0.9, 3.0, mud)) + F * 0.5, 0.0, 1.0);
        alpha = max(alpha * smoothstep(0.0, 0.1, depth), foam * 0.9);
        #ifdef OCEAN
        alpha = max(alpha, 0.0) * smoothstep(0.0, 0.4, depth);
        #endif
        col = applyFog(col, dist);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
