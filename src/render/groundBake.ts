import * as THREE from "three";
import { NEAR_MIN, NEAR_SPAN } from "../config";
import type { CityData } from "../world/cityGen";
import { U } from "./shared";

const px = (v: number, size: number) => ((v - NEAR_MIN) / NEAR_SPAN) * size;

/** Zone map: R channel = zone id * 32 (paved, park, industrial, plaza, dirt). */
export function bakeGround(city: CityData) {
  const S = 2048, cv = document.createElement("canvas"); cv.width = cv.height = S;
  const g = cv.getContext("2d")!; g.fillStyle = "#000"; g.fillRect(0, 0, S, S);
  const id = (n: number) => `rgb(${n * 32},0,0)`;
  for (const b of city.blocks) {
    if (b.type === "hill" || b.type === "edge") continue;
    g.fillStyle = b.type === "park" ? id(2) : b.zone === "industrial" ? id(3) : b.zone === "downtown" ? id(4) : id(1);
    const x = px(b.x0 - 2.5, S), z = px(b.z0 - 2.5, S);
    g.fillRect(x, z, px(b.x1 + 2.5, S) - x, px(b.z1 + 2.5, S) - z);
  }
  const zone = new THREE.CanvasTexture(cv);
  zone.minFilter = zone.magFilter = THREE.NearestFilter; zone.generateMipmaps = false;
  U.uZoneMap.value = zone;

  const G = 1024, gc = document.createElement("canvas"); gc.width = gc.height = G;
  const gg = gc.getContext("2d")!; gg.fillStyle = "#000"; gg.fillRect(0, 0, G, G); gg.globalCompositeOperation = "lighter";
  for (const l of city.lamps) {
    const x = px(l.x + Math.cos(l.rot) * 1.8, G), z = px(l.z - Math.sin(l.rot) * 1.8, G), r = (13 / NEAR_SPAN) * G;
    const gr = gg.createRadialGradient(x, z, 0, x, z, r); gr.addColorStop(0, "rgba(255,170,80,0.34)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    gg.fillStyle = gr; gg.fillRect(x - r, z - r, r * 2, r * 2);
  }
  const glow = new THREE.CanvasTexture(gc); glow.colorSpace = THREE.SRGBColorSpace; U.uGlow.value = glow;

  // crack canvas (drawn into by the earthquake)
  const cc = document.createElement("canvas"); cc.width = cc.height = 2048;
  const crack = new THREE.CanvasTexture(cc); U.uCrack.value = crack;

  // analytic road arrays
  const fill = (lines: typeof city.xs, p: Float32Array, w: Float32Array) => { lines.forEach((l, i) => { p[i] = l.pos; w[i] = l.hw; }); return lines.length; };
  U.uRN.value.set(fill(city.xs, U.uRX.value, U.uRXW.value), fill(city.zs, U.uRZ.value, U.uRZW.value));
  return { crackCanvas: cc, crackTex: crack };
}
