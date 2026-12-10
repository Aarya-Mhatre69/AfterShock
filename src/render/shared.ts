import * as THREE from "three";

/** Uniforms shared by every custom shader. Mutate `.value` and every material sees it. */
export const U = {
  uTime: { value: 0 },
  uNight: { value: 0 },
  uStorm: { value: 0 },
  uWet: { value: 0 },
  uFlash: { value: 0 },
  uBlackout: { value: new THREE.Vector4(0, 0, 0, 0) },   // cx, cz, radius, amount(0..1)
  uFloodTex: { value: null as THREE.Texture | null },
  uFloodInfo: { value: new THREE.Vector4(-1200, -1200, 2400, 0) },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color() },
  uMoonDir: { value: new THREE.Vector3(0, 1, 0) },
  uZenith: { value: new THREE.Color() },
  uHorizon: { value: new THREE.Color() },
  uFogColor: { value: new THREE.Color() },
  uFogDensity: { value: 0.0003 },
  uQuake: { value: new THREE.Vector4(0, 0, 0, 0) },      // ex, ez, S-wave radius, amplitude
  uCrack: { value: null as THREE.Texture | null },
  uZoneMap: { value: null as THREE.Texture | null },
  uGlow: { value: null as THREE.Texture | null },
  uRX: { value: new Float32Array(64) }, uRXW: { value: new Float32Array(64) },
  uRZ: { value: new Float32Array(64) }, uRZW: { value: new Float32Array(64) },
  uRN: { value: new THREE.Vector2(0, 0) },
  uWind: { value: 0 },
};

export const GLSL_COMMON = /* glsl */ `
uniform vec3 uSunDir, uSunColor, uMoonDir, uZenith, uHorizon, uFogColor;
uniform float uFogDensity, uNight, uTime, uStorm, uWet, uFlash;
uniform vec4 uBlackout;
float hash12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f);
  return mix(mix(hash12(i), hash12(i+vec2(1,0)), f.x), mix(hash12(i+vec2(0,1)), hash12(i+vec2(1,1)), f.x), f.y); }
float fbm4(vec2 p){ float s = 0.0, a = 0.5; for(int i=0;i<4;i++){ s += a*vnoise(p); p = p*2.03 + 7.1; a *= 0.5; } return s / 0.9375; }
vec3 skyColor(vec3 d){
  float up = clamp(d.y, -1.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, pow(max(up, 0.0), 0.5));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.10 + pow(sd, 64.0) * 0.3) * (1.0 - uStorm);
  col = mix(col, uHorizon * 0.55, smoothstep(0.0, -0.25, up));
  return col;
}
vec3 applyFog(vec3 col, float dist){
  float f = 1.0 - exp(-pow(dist * uFogDensity, 1.6));
  return mix(col, uFogColor, clamp(f, 0.0, 1.0));
}
// 1 = lights on, 0 = blacked out
float powerAt(vec2 p){
  float d = length(p - uBlackout.xy);
  return 1.0 - uBlackout.w * smoothstep(uBlackout.z, uBlackout.z - 90.0, d) * step(1.0, uBlackout.z);
}
`;
