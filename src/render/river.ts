import * as THREE from "three";
import type { Ctx } from "../core";
import { coastZ, groundY, riverBed, riverHW, riverX } from "../world/terrain";
import { smoothstep } from "../util";
import { U } from "./shared";

const Z0 = -2500, Z1 = 60;
/** a slowly varying width factor so the banks wander like a real river */
const wob = (z: number) => 0.5 + 0.5 * Math.sin(z * 0.0113 + 1) * Math.cos(z * 0.0047 + 0.4);

/** River from the far mountains to the sea: a flowing ribbon on the carved channel, over a muddy bank strip. */
export class River {
  constructor(ctx: Ctx) {
    const build = (half: (z: number) => number, lift: (z: number) => number, cols: number) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = []; let n = 0;
      for (let z = Z0; z <= Z1; z += 8, n++) {
        const x = riverX(z), hw = half(z), y = lift(z);
        for (let k = 0; k <= cols; k++) { const u = k / cols; pos.push(x + (u * 2 - 1) * hw, y, z); uv.push(u, z * 0.03); }
      }
      for (let i = 0; i < n - 1; i++) for (let k = 0; k < cols; k++) { const a = i * (cols + 1) + k, b = a + 1, c = a + cols + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
    };
    const surf = (z: number) => (z < -30 ? riverBed(z) + 0.85 : riverBed(-30) + 0.85 + (0.12 - riverBed(-30) - 0.85) * smoothstep(-30, 50, z));
    const water = (z: number) => riverHW(z) * (0.84 + 0.1 * wob(z)), mud = (z: number) => riverHW(z) * (1.04 + 0.05 * wob(z + 40));
    // muddy / sandy bank strip just above the channel floor
    const mudMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
      vertexShader: `varying vec2 vUv; varying float vZ; void main(){ vUv = uv; vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv; varying float vZ; void main(){ float e = smoothstep(0.0, 0.42, vUv.x) * smoothstep(1.0, 0.58, vUv.x); float f = smoothstep(${Z1.toFixed(1)}, ${(Z1 - 60).toFixed(1)}, vZ); float n = fract(sin(dot(floor(vUv * vec2(40.0, 900.0)), vec2(12.9, 78.2))) * 43758.5);
        vec3 c = mix(vec3(0.43, 0.38, 0.27), vec3(0.55, 0.5, 0.36), n * 0.6); gl_FragColor = vec4(c, e * 0.85 * f); }` });
    const mm = new THREE.Mesh(build(mud, (z) => surf(z) - 0.62, 8), mudMat); mm.frustumCulled = false; mm.renderOrder = 1; ctx.scene.add(mm);
    const mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uT: U.uTime },
      vertexShader: `varying vec2 vUv; varying float vZ; void main(){ vUv = uv; vZ = position.z; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform float uT; varying vec2 vUv; varying float vZ;
        float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
        void main(){
          float edge = smoothstep(0.0, 0.3, vUv.x) * smoothstep(1.0, 0.7, vUv.x);
          vec2 p = vec2(vUv.x * 5.0, vUv.y * 1.5 - uT * 0.8);
          float w = n(p * 2.0) * 0.6 + n(p * 5.0 + 3.0) * 0.4, streak = smoothstep(0.64, 0.92, n(vec2(vUv.x * 12.0, vUv.y * 0.8 - uT * 1.4)));
          vec3 deep = vec3(0.06, 0.22, 0.3), shallow = vec3(0.24, 0.45, 0.47);
          vec3 c = mix(deep, shallow, w * 0.6 + (1.0 - edge) * 0.55) + vec3(0.6, 0.7, 0.74) * streak * 0.28;
          float foam = (1.0 - edge) * smoothstep(0.5, 0.85, n(p * 4.0 + 9.0)) * 0.45;
          float a = (0.82 * edge + 0.12) * smoothstep(${Z1.toFixed(1)}, ${(Z1 - 70).toFixed(1)}, vZ);
          gl_FragColor = vec4(c + foam, clamp(a, 0.0, 0.9)); }` });
    const wm = new THREE.Mesh(build(water, surf, 10), mat); wm.frustumCulled = false; wm.renderOrder = 2; ctx.scene.add(wm);
  }
}
