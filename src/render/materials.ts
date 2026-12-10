import * as THREE from "three";
import { NEAR_MIN, NEAR_SPAN } from "../config";
import { GLSL_COMMON, U } from "./shared";

const FLOOD_GLSL = /* glsl */ `
uniform sampler2D uFloodTex; uniform vec4 uFloodInfo;
vec2 floodAt(vec2 xz){ // x = depth, y = surface elevation
  vec2 uv = (xz - uFloodInfo.xy) / uFloodInfo.z;
  if (uFloodInfo.w < 0.5 || uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec2(0.0, -1000.0);
  return texture2D(uFloodTex, uv).rg;
}`;

/** Instanced building material: PBR + procedural facades, night windows, damage, fire, flood stain. */
export function createBuildingMaterial(cyl = false) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0.0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uNight: U.uNight, uTime: U.uTime, uBlackout: U.uBlackout, uFloodTex: U.uFloodTex, uFloodInfo: U.uFloodInfo, uWet: U.uWet });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        attribute float aSeed; attribute float aKind; attribute float aDamage; attribute float aFire; attribute float aBaseY;
        varying vec3 vLoc; varying vec3 vNrmL; varying float vSeed; varying float vKind; varying float vDmg; varying float vFire; varying vec3 vWp; varying vec3 vSc;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vec3 sc = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        vLoc = vec3((position.x + 0.5) * sc.x, position.y * sc.y + aBaseY, (position.z + 0.5) * sc.z);
        vSc = sc; vNrmL = normal; vSeed = aSeed; vKind = aKind; vDmg = aDamage; vFire = aFire;`)
      .replace("#include <project_vertex>", `#include <project_vertex>
        vWp = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uNight, uTime, uWet; uniform vec4 uBlackout;
        varying vec3 vLoc; varying vec3 vNrmL; varying float vSeed; varying float vKind; varying float vDmg; varying float vFire; varying vec3 vWp; varying vec3 vSc;
        ${FLOOD_GLSL}
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
        float powerAt(vec2 p){ float d = length(p - uBlackout.xy); return 1.0 - uBlackout.w * smoothstep(uBlackout.z, uBlackout.z - 90.0, d) * step(1.0, uBlackout.z); }
        float gGlass = 0.0; vec3 gEmit = vec3(0.0); float gRough = 0.8; float gMetal = 0.0;
        float band(float v, float a, float b, float aa){ return smoothstep(a - aa, a + aa, v) * (1.0 - smoothstep(b - aa, b + aa, v)); }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          vec3 an = abs(vNrmL);
          bool wall = an.y < 0.5;
          int kind = int(vKind + 0.5);
          float seed = vSeed;
          vec3 albedo = diffuseColor.rgb;
          float power = powerAt(vWp.xz);
          float uC = an.x > an.z ? vLoc.z : vLoc.x;
          ${cyl ? 'uC = atan(vLoc.z - 0.5 * vSc.z, vLoc.x - 0.5 * vSc.x) * 0.5 * vSc.x;' : ''}
          float fireOn = step(vFire, 1.01) * vFire;
          float burnt = step(1.5, vFire);
          vec3 emit = vec3(0.0);
          float glass = 0.0, avgCover = 0.0, litP = 0.0;
          if (kind == 4) {                                   // rubble: broken concrete
            float n = vn(vWp.xz * 1.3) * 0.6 + vn(vWp.xz * 5.0 + vWp.y) * 0.4;
            albedo = mix(vec3(0.26, 0.25, 0.24), vec3(0.5, 0.47, 0.43), n);
            gRough = 0.95;
          } else if (kind == 5 || kind == 6) {              // metal spire / rooftop plant
            albedo = mix(vec3(0.5, 0.52, 0.54), albedo, 0.15) * (0.7 + 0.5 * vn(vLoc.xz * 2.0)); gRough = 0.5; gMetal = 0.6;
          } else if (kind == 7) {                           // pitched roof
            albedo *= 0.8 * (0.8 + 0.4 * vn(vWp.xz * 1.5)); gRough = 0.85;
          } else if (!wall) {                               // flat roof: tar / gravel / paint patches
            float n = vn(vWp.xz * 0.6) * 0.5 + vn(vWp.xz * 4.0) * 0.5;
            albedo = mix(vec3(0.16, 0.16, 0.17), vec3(0.38, 0.37, 0.35), n);
            if (h12(floor(vWp.xz / 9.0) + seed * 50.0) > 0.78) albedo = mix(albedo, vec3(0.62, 0.6, 0.55), 0.6);
            gRough = 0.9;
          } else {
            float cw = 3.2, fh = 3.2; vec4 rect = vec4(0.25, 0.75, 0.28, 0.8);
            vec3 glassC = vec3(0.05, 0.09, 0.12); litP = 0.4;
            if (kind == 0) { cw = 1.5; fh = 3.9; rect = vec4(0.03, 0.97, 0.1, 0.88); glassC = vec3(0.03, 0.08, 0.11); litP = 0.34; }
            else if (kind == 1) { cw = 3.4; fh = 3.2; rect = vec4(0.2, 0.8, 0.26, 0.82); litP = 0.42; }
            else if (kind == 2) { cw = 3.0; fh = 3.1; rect = vec4(0.3, 0.7, 0.3, 0.78); litP = 0.38; }
            else if (kind == 3) { cw = 5.0; fh = 8.0; rect = vec4(0.05, 0.95, 0.74, 0.9); glassC = vec3(0.12, 0.13, 0.1); litP = 0.12; }
            float fu = uC / cw, fv = vLoc.y / fh;
            vec2 cell = vec2(floor(fu), floor(fv));
            vec2 fr = vec2(fract(fu), fract(fv));
            float aa = max(fwidth(fu), fwidth(fv));
            float lod = clamp(aa * 1.2, 0.0, 1.0);
            float mask = band(fr.x, rect.x, rect.y, aa * 0.6) * band(fr.y, rect.z, rect.w, aa * 0.6);
            ${cyl ? 'float slabC = band(fr.y, 0.0, 0.12, aa); mask *= 1.0 - slabC;' : ''}
            avgCover = (rect.y - rect.x) * (rect.w - rect.z);
            float rnd = h12(cell + seed * 97.0);
            float rnd2 = h12(cell * 1.7 + seed * 31.0 + 5.0);
            // blown-out panes and cracks from damage
            float blown = step(rnd2, vDmg * 0.8);
            mask *= 1.0 - 0.0 * blown;
            glass = mask * (1.0 - lod);
            if (kind == 3) {                               // corrugated cladding
              float cor = 0.85 + 0.15 * sin(uC * 6.0);
              albedo *= cor;
            }
            if (kind == 1 || kind == 2) {                  // slab edges / sills
              float slab = band(fr.y, 0.0, 0.07, aa) ; albedo *= 1.0 - 0.28 * slab;
              if (kind == 2) albedo *= 1.0 - 0.18 * band(fr.y, rect.z - 0.06, rect.z, aa) * band(fr.x, rect.x - 0.06, rect.y + 0.06, aa);
            }
            if (kind == 0) { glassC *= 0.7 + 0.8 * h12(vec2(cell.x * 0.37, cell.y) + seed * 13.0); albedo = mix(albedo * 0.7, glassC * 0.5 + albedo * 0.45, mask); ${cyl ? 'albedo = mix(albedo, vec3(0.93, 0.92, 0.88), slabC * 0.9);' : ''} }
            else albedo = mix(albedo, glassC * (0.6 + 0.9 * rnd2) + vec3(0.02), mask);
            albedo = mix(albedo, albedo * 0.7 + vec3(0.03), lod * 0.0);
            // lit windows (night)
            float floorOn = step(0.35, h12(vec2(cell.y, seed * 91.0)));
            float lit = step(rnd, litP) * mix(1.0, floorOn, kind == 0 ? 1.0 : 0.0);
            vec3 warm = mix(vec3(1.0, 0.74, 0.42), vec3(0.75, 0.88, 1.0), step(0.78, rnd2)) * (1.3 + 1.2 * rnd2);
            if (kind == 3) warm = vec3(1.0, 0.85, 0.55) * 1.4;
            float pw = power * (1.0 - clamp(vDmg * 1.3, 0.0, 1.0)) * (1.0 - burnt);
            emit = warm * lit * mask * (1.0 - lod) * uNight * pw * 1.6;
            emit += warm * 0.5 * litP * avgCover * lod * uNight * pw * 1.2;
            if (kind == 0) emit += albedo * mask * (1.0 - lod) * (0.35 + 0.5 * rnd2) * 0.3;   // vivid neon-tinted panes
            // fire glowing through the windows
            float flick = 0.7 + 0.3 * sin(uTime * 9.0 + rnd * 40.0) * sin(uTime * 5.3 + rnd2 * 20.0);
            emit += vec3(1.0, 0.32, 0.05) * fireOn * flick * (mask * (1.0 - lod) + 0.4 * lod * avgCover) * 3.2 * step(rnd2, 0.55 + 0.4 * fireOn);
            gRough = mix(0.85, kind == 0 ? 0.1 : 0.25, mask);
            gMetal = mix(0.0, kind == 0 ? 0.75 : 0.1, mask);
            // base grime / contact darkening
            albedo *= mix(0.62, 1.0, smoothstep(0.0, 5.0, vLoc.y));
            // cracks
            float cn = vn(vec2(uC * 0.4 + seed * 7.0, vLoc.y * 0.3 + seed * 3.0));
            float crack = (1.0 - smoothstep(0.0, 0.02 + 0.035 * vDmg, abs(cn - 0.5))) * smoothstep(0.12, 0.5, vDmg);
            albedo *= 1.0 - crack * 0.85;
            albedo = mix(albedo, vec3(0.5, 0.46, 0.4), vDmg * 0.3);
          }
          // soot
          albedo = mix(albedo, albedo * vec3(0.16, 0.15, 0.15), clamp(burnt * 0.85 + fireOn * 0.35, 0.0, 1.0));
          // flood stain: everything below the water surface
          vec2 fl = floodAt(vWp.xz);
          float under = step(vWp.y, fl.y) * step(0.05, fl.x);
          albedo = mix(albedo, vec3(0.18, 0.13, 0.09), under * 0.7);
          gRough = mix(gRough, 0.95, under);
          gEmit = emit * (1.0 - under);
          diffuseColor.rgb = albedo; gGlass = glass;
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = mix(gRough, max(0.18, gRough * 0.45), uWet * 0.5);`)
      .replace("#include <metalnessmap_fragment>", `#include <metalnessmap_fragment>
        metalnessFactor = gMetal;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += gEmit;`);
  };
  mat.customProgramCacheKey = () => "aftershock-building" + (cyl ? "-cyl" : "");
  return mat;
}

/** Terrain: natural ground, analytic roads, zone map, cracks, lamp glow, flood wetness, quake wave. */
export function createGroundMaterial(isFar = false) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uNight: U.uNight, uTime: U.uTime, uWet: U.uWet, uBlackout: U.uBlackout, uFloodTex: U.uFloodTex, uFloodInfo: U.uFloodInfo,
      uQuake: U.uQuake, uCrack: U.uCrack, uZoneMap: U.uZoneMap, uGlow: U.uGlow, uRX: U.uRX, uRXW: U.uRXW, uRZ: U.uRZ, uRZW: U.uRZW, uRN: U.uRN,
    });
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", `#include <common>
        uniform vec4 uQuake; varying vec3 vWp; varying vec3 vNw;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        ${isFar ? "" : `{ float rq = length(position.xz - uQuake.xy); float wv = exp(-pow((rq - uQuake.z) / 28.0, 2.0)) * uQuake.w;
          transformed.y += wv * sin((rq - uQuake.z) * 0.22) * 0.55; }`}
        vWp = transformed; vNw = normal;`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform float uNight, uTime, uWet; uniform vec4 uBlackout, uQuake;
        uniform sampler2D uCrack, uZoneMap, uGlow;
        uniform float uRX[64], uRXW[64], uRZ[64], uRZW[64]; uniform vec2 uRN;
        varying vec3 vWp; varying vec3 vNw;
        ${FLOOD_GLSL}
        float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
        float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.0-2.0*f); return mix(mix(h12(i), h12(i+vec2(1,0)), f.x), mix(h12(i+vec2(0,1)), h12(i+vec2(1,1)), f.x), f.y); }
        float fb(vec2 p){ return vn(p) * 0.5 + vn(p * 2.1 + 3.0) * 0.25 + vn(p * 4.3 + 7.0) * 0.125 + vn(p * 8.7 + 1.0) * 0.0625; }
        float powerAt2(vec2 p){ float d = length(p - uBlackout.xy); return 1.0 - uBlackout.w * smoothstep(uBlackout.z, uBlackout.z - 90.0, d) * step(1.0, uBlackout.z); }
        // nearest road line (binary search on sorted arrays)
        void nearest(float v, bool isX, out float c, out float hw){
          int n = int(isX ? uRN.x : uRN.y);
          int lo = 0, hi = n - 1;
          for (int i = 0; i < 6; i++) { int mid = (lo + hi) / 2; float m = isX ? uRX[mid] : uRZ[mid]; if (m <= v) lo = mid; else hi = mid; }
          float a = isX ? uRX[lo] : uRZ[lo], b = isX ? uRX[min(lo + 1, n - 1)] : uRZ[min(lo + 1, n - 1)];
          float ha = isX ? uRXW[lo] : uRZW[lo], hb = isX ? uRXW[min(lo + 1, n - 1)] : uRZW[min(lo + 1, n - 1)];
          if (abs(v - a) <= abs(v - b)) { c = a; hw = ha; } else { c = b; hw = hb; }
        }
        vec3 gAlb; float gRgh; vec3 gEm;`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        {
          vec3 wp = vWp; vec2 xz = wp.xz;
          vec3 n = normalize(vNw);
          float h = wp.y, slope = 1.0 - n.y;
          float nA = fb(xz * 0.01), nB = fb(xz * 0.06 + 20.0), nC = vn(xz * 0.9);
          // natural palette
          vec3 sand = mix(vec3(0.62, 0.55, 0.40), vec3(0.72, 0.66, 0.5), nB);
          vec3 grass = mix(vec3(0.17, 0.27, 0.09), vec3(0.28, 0.36, 0.12), nA);
          vec3 dry = mix(vec3(0.38, 0.34, 0.18), vec3(0.45, 0.38, 0.22), nB);
          vec3 forest = mix(vec3(0.07, 0.15, 0.06), vec3(0.11, 0.2, 0.08), nB);
          vec3 rock = mix(vec3(0.3, 0.28, 0.25), vec3(0.45, 0.4, 0.34), nB);
          vec3 seabed = mix(vec3(0.38, 0.34, 0.25), vec3(0.05, 0.12, 0.15), smoothstep(-0.5, -7.0, h));
          vec3 c = grass;
          c = mix(c, dry, smoothstep(0.45, 0.8, nA) * 0.8);
          c = mix(c, forest, smoothstep(14.0, 40.0, h));
          c = mix(c, rock, smoothstep(160.0, 340.0, h));
          c = mix(c, rock, smoothstep(0.22, 0.5, slope));
          c = mix(c, sand, 1.0 - smoothstep(1.2, 2.8, h + (nA - 0.5) * 1.4));
          c = mix(c, seabed, 1.0 - smoothstep(-0.3, 0.3, h));
          c *= 0.85 + 0.3 * nC;
          // muddy, wide river banks (same river formula as world/terrain.ts)
          float rxc = 260.0 + 170.0 * sin(xz.y * 0.0032 + 0.4) + 34.0 * sin(xz.y * 0.009) + 26.0 * sin(xz.y * 0.019 + 1.3) * (1.0 - smoothstep(-120.0, 200.0, xz.y));
          float rdist = abs(xz.x - rxc) - (15.0 + 18.0 * smoothstep(-1100.0, 250.0, xz.y) + 14.0 * smoothstep(-300.0, 450.0, xz.y) + 26.0 * smoothstep(150.0, 650.0, xz.y));
          float bw = 8.0 + 14.0 * smoothstep(150.0, 560.0, xz.y) + 5.0 * (nA - 0.5);
          float bank = (1.0 - smoothstep(-2.0, bw, rdist)) * step(xz.y, 640.0) * step(-0.4, h);
          c = mix(c, mix(vec3(0.27, 0.21, 0.14), vec3(0.4, 0.33, 0.22), nB), bank * 0.9);
          c = mix(c, vec3(0.62, 0.55, 0.4), (1.0 - smoothstep(bw * 0.6, bw * 1.8, rdist)) * (1.0 - bank) * 0.35 * step(xz.y, 640.0) * step(-0.4, h));
          float rough = 0.95;
          vec3 em = vec3(0.0);
          ${isFar ? "" : `
          // urban layer
          vec2 uvz = (xz - vec2(${NEAR_MIN.toFixed(1)})) / ${NEAR_SPAN.toFixed(1)};
          float inCity = step(0.0, uvz.x) * step(uvz.x, 1.0) * step(0.0, uvz.y) * step(uvz.y, 1.0);
          float zone = floor(texture2D(uZoneMap, uvz).r * 255.0 / 32.0 + 0.5) * inCity;
          vec3 paved = mix(vec3(0.34, 0.33, 0.31), vec3(0.45, 0.43, 0.4), nB);
          paved *= 0.9 + 0.2 * step(0.5, h12(floor(xz / 3.0)));
          vec3 urban = paved; float urbanA = 0.0;
          if (zone > 0.5 && zone < 1.5) { urbanA = 1.0; urban = paved; }
          else if (zone < 2.5 && zone > 1.5) { urbanA = 1.0; urban = mix(vec3(0.12, 0.26, 0.07), vec3(0.2, 0.34, 0.09), nA) * (0.9 + 0.25 * nC); }
          else if (zone < 3.5 && zone > 2.5) { urbanA = 1.0; urban = mix(vec3(0.3, 0.3, 0.3), vec3(0.18, 0.17, 0.16), smoothstep(0.5, 0.8, nB)); }
          else if (zone < 4.5 && zone > 3.5) { urbanA = 1.0; urban = mix(vec3(0.58, 0.55, 0.5), vec3(0.5, 0.47, 0.42), step(0.5, h12(floor(xz / 2.0)))); }
          else if (zone > 4.5) { urbanA = 1.0; urban = mix(vec3(0.36, 0.27, 0.18), vec3(0.45, 0.36, 0.24), nB); }
          // roads
          float cx, hwx, cz, hwz;
          nearest(xz.x, true, cx, hwx); nearest(xz.y, false, cz, hwz);
          float dx = abs(xz.x - cx), dz = abs(xz.y - cz);
          float riverKeep = mix(1.0, smoothstep(1.0, 9.0, rdist), step(xz.y, 560.0));
          float onLand = smoothstep(0.7, 1.1, h) * (1.0 - smoothstep(0.1, 0.3, slope)) * inCity * riverKeep;
          float rx = 1.0 - smoothstep(hwx - 0.1, hwx + 0.1, dx), rz = 1.0 - smoothstep(hwz - 0.1, hwz + 0.1, dz);
          float udx = (xz.x - 90.0) * (xz.x > 90.0 ? 0.72 : 0.94), udz = (xz.y - 300.0) * 0.9, udn = sin(xz.x * 0.0036 + 1.1) * 0.5 + sin(xz.y * 0.0047 + 0.3) * 0.35 + sin((xz.x + xz.y) * 0.0029) * 0.25;
          float uf = 1.0 - smoothstep(930.0, 1040.0, length(vec2(udx, udz)) * (1.0 + 0.12 * udn)), ufM = 1.0;
          rx *= mix(uf, ufM, step(8.0, hwx)); rz *= mix(uf, ufM, step(8.0, hwz));
          float road = max(rx, rz) * onLand;
          float walk = max((1.0 - smoothstep(hwx + 2.8, hwx + 3.0, dx)) * mix(uf, ufM, step(8.0, hwx)), (1.0 - smoothstep(hwz + 2.8, hwz + 3.0, dz)) * mix(uf, ufM, step(8.0, hwz))) * onLand * (1.0 - road);
          urban = mix(urban, mix(vec3(0.5, 0.49, 0.47), vec3(0.42, 0.41, 0.4), nC) * (0.92 + 0.12 * step(0.5, h12(floor(xz / 1.4)))), walk);
          urbanA = max(urbanA, walk);
          vec3 asphalt = mix(vec3(0.075, 0.075, 0.08), vec3(0.13, 0.13, 0.135), nB) * (0.85 + 0.3 * nC);
          // wheel wear + patches
          asphalt *= 1.0 - 0.18 * (smoothstep(0.35, 0.0, abs(dx - hwx * 0.5)) * rx + smoothstep(0.35, 0.0, abs(dz - hwz * 0.5)) * rz);
          asphalt *= 0.9 + 0.2 * step(0.78, vn(xz * 0.4));
          float inter = rx * rz;
          vec3 mark = vec3(0.0); float markA = 0.0;
          float majX = step(8.0, hwx), majZ = step(8.0, hwz);
          // centre dashes (not through intersections)
          float dashZ = step(0.5, fract(xz.y / 8.0)), dashX = step(0.5, fract(xz.x / 8.0));
          float cl = rx * (1.0 - rz) * (1.0 - smoothstep(0.1, 0.18, dx)) * dashZ + rz * (1.0 - rx) * (1.0 - smoothstep(0.1, 0.18, dz)) * dashX;
          float edgeL = rx * (1.0 - rz) * majX * (1.0 - smoothstep(0.08, 0.16, abs(dx - (hwx - 0.6)))) + rz * (1.0 - rx) * majZ * (1.0 - smoothstep(0.08, 0.16, abs(dz - (hwz - 0.6))));
          // zebra crossings beside intersections
          float zebX = rx * smoothstep(hwz + 0.8, hwz + 1.0, dz) * (1.0 - smoothstep(hwz + 3.6, hwz + 3.8, dz)) * step(0.45, fract(xz.x / 1.1)) * step(dx, hwx - 0.7) * (1.0 - rz);
          float zebZ = rz * smoothstep(hwx + 0.8, hwx + 1.0, dx) * (1.0 - smoothstep(hwx + 3.6, hwx + 3.8, dx)) * step(0.45, fract(xz.y / 1.1)) * step(dz, hwz - 0.7) * (1.0 - rx);
          markA = clamp(cl * 0.9 + edgeL * 0.8 + zebX + zebZ, 0.0, 1.0) * onLand;
          mark = mix(vec3(0.75, 0.72, 0.55), vec3(0.82, 0.82, 0.8), step(0.5, edgeL + zebX + zebZ));
          asphalt = mix(asphalt, mark, markA * (0.75 + 0.25 * nC));
          // boulevard median (wide avenues): kerbed green strip down the middle
          float medA = (rx * (1.0 - rz) * step(12.0, hwx) * (1.0 - smoothstep(1.7, 1.9, dx)) + rz * (1.0 - rx) * step(12.0, hwz) * (1.0 - smoothstep(1.7, 1.9, dz))) * onLand;
          float medK = (rx * (1.0 - rz) * step(12.0, hwx) * (1.0 - smoothstep(2.1, 2.3, dx)) + rz * (1.0 - rx) * step(12.0, hwz) * (1.0 - smoothstep(2.1, 2.3, dz))) * onLand;
          asphalt = mix(asphalt, vec3(0.5, 0.49, 0.46), medK); asphalt = mix(asphalt, mix(vec3(0.13, 0.27, 0.08), vec3(0.22, 0.36, 0.11), nC), medA);
          urban = mix(urban, asphalt, road); urbanA = max(urbanA, road);
          c = mix(c, urban, urbanA * onLand + urbanA * (1.0 - onLand) * step(1.2, h) * 0.0);
          c = mix(c, urban, urbanA * (1.0 - onLand) * step(1.1, h) * (1.0 - step(0.5, road)) * 0.0);
          rough = mix(rough, mix(0.9, 0.62, road), urbanA * onLand);
          // cracks from earthquakes
          float ck = texture2D(uCrack, uvz).a * inCity;
          c = mix(c, vec3(0.02, 0.018, 0.016), clamp(ck * 1.3, 0.0, 1.0));
          // night lamp pools
          vec3 gl = texture2D(uGlow, uvz).rgb * inCity;
          em += gl * uNight * powerAt2(xz) * 1.4;
          // quake wavefront dust shimmer
          float rq = length(xz - uQuake.xy); float ring = exp(-pow((rq - uQuake.z) / 20.0, 2.0)) * uQuake.w;
          c = mix(c, vec3(0.55, 0.5, 0.42), ring * 0.35);
          // flood: mud-stained and wet
          vec2 fl = floodAt(xz);
          float wetF = smoothstep(0.0, 0.25, fl.x);
          c = mix(c, c * vec3(0.5, 0.42, 0.33), wetF * 0.8);
          // rain wetness + puddles
          float pud = smoothstep(0.5, 0.75, fb(xz * 0.12)) * uWet;
          c *= 1.0 - 0.35 * uWet;
          rough = mix(rough, mix(0.12, 0.35, 1.0 - pud), uWet * urbanA);
          rough = mix(rough, 0.2, wetF);
          `}
          gAlb = c; gRgh = rough; gEm = em;
          diffuseColor.rgb = c;
        }`)
      .replace("#include <roughnessmap_fragment>", `#include <roughnessmap_fragment>
        roughnessFactor = gRgh;`)
      .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance += gEm;`);
  };
  mat.customProgramCacheKey = () => (isFar ? "aftershock-ground-far" : "aftershock-ground");
  return mat;
}

export { GLSL_COMMON };
