import * as THREE from "three";
import type { Ctx } from "../core";
import type { CityData as GeneratedCity } from "../world/cityGen";
import { coastZ, riverBed, riverHW, riverX } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

const sstep = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const surf = (z: number) => (z < -30 ? riverBed(z) + 0.85 : riverBed(-30) + 0.85 + (0.12 - riverBed(-30) - 0.85) * sstep(-30, 50, z));
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

interface Boat { g: THREE.Group; wake: THREE.Mesh; z0: number; z1: number; z: number; dir: 1 | -1; speed: number; off: number; ph: number; sink: number; kind: number }

/** Life on the river: ferries, tugs and sailboats that patrol the stretches between bridges, wakes behind them, morning mist over the mouth.
 *  In a storm they run for the bank and rock heavily; in a flood or tsunami they capsize and sink. */
export class RiverLife {
  private boats: Boat[] = []; private mist: { s: THREE.Sprite; base: number; ph: number; x: number; z: number }[] = []; private t = 0;
  constructor(private ctx: Ctx, city: GeneratedCity) {
    const r = rng(404);
    // river stretches free of bridges: boats only patrol between them
    const cross = city.bridges.map((b) => (b.axis === "z" ? b.pos : (b.a + b.b) / 2)).concat([-520, -330, -70, 330, 430, 505]).sort((a, b) => a - b);
    const gaps: [number, number][] = []; let prev = -260;
    for (const c of cross) { if (c - prev > 150) gaps.push([prev + 40, c - 40]); prev = Math.max(prev, c); }
    const last = coastZ(riverX(prev)) - 60; if (last - prev > 150) gaps.push([prev + 40, last]);
    const hullCols = ["#c9473f", "#2f6fb3", "#e8edf0", "#f0b429", "#3d8f5a"];
    const makeGeo = (kind: number, col: string) => {
      if (kind === 0) return merge([paint(box(13, 1.6, 3.8, 0, 0, 0), "#2f353b"), paint(box(11, 0.6, 3.4, 0, 1.6, 0), col), paint(box(5, 2.6, 3, -1, 2.2, 0), "#eef1f3"), paint(box(5.2, 0.8, 3.2, -1, 4.8, 0), col), paint(box(1, 2.6, 1, -3.2, 4.8, 0), "#2f353b"), paint(box(3, 1.4, 3.8, 5.2, 1.6, 0), col)]); // ferry
      if (kind === 1) return merge([paint(box(8, 1.5, 3, 0, 0, 0), col), paint(box(3.4, 2.2, 2.4, -0.8, 1.5, 0), "#eef1f3"), paint(box(0.8, 2.6, 0.8, -2.2, 3.7, 0), "#2f353b"), paint(box(9, 0.4, 3.2, 0, 1.4, 0), "#2f353b")]); // tug
      return merge([paint(box(6, 1, 2.2, 0, 0, 0), "#eef1f3"), paint(box(0.25, 9, 0.25, 0, 1, 0), "#9aa5ae"), paint(new THREE.BoxGeometry(0.1, 7.6, 3.6).rotateZ(0.08).translate(-0.6, 5, 0).toNonIndexed(), "#fbfaf4"), paint(box(1.6, 0.8, 1.6, 1.4, 1, 0), col)]); // sailboat
    };
    const wakeTex = (() => { const cv = document.createElement("canvas"); cv.width = 64; cv.height = 128; const g = cv.getContext("2d")!; const gr = g.createLinearGradient(0, 0, 0, 128); gr.addColorStop(0, "rgba(255,255,255,0.8)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.beginPath(); g.moveTo(32, 0); g.lineTo(60, 128); g.lineTo(4, 128); g.closePath(); g.fill(); const t = new THREE.CanvasTexture(cv); return t; })();
    const wakeMat = new THREE.MeshBasicMaterial({ map: wakeTex, transparent: true, depthWrite: false, opacity: 0.55, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    let n = 0;
    for (const [z0, z1] of gaps) {
      const count = Math.min(2, Math.max(1, Math.round((z1 - z0) / 300)));
      for (let k = 0; k < count && n < 10; k++, n++) {
        const kind = Math.floor(r() * 3), g = new THREE.Group(), m = new THREE.Mesh(makeGeo(kind, hullCols[Math.floor(r() * hullCols.length)]), vcMat()); m.castShadow = true; m.rotation.y = Math.PI / 2; g.add(m);
        const L = kind === 0 ? 13 : kind === 1 ? 8 : 6, wake = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.9, L * 3.2).rotateX(-Math.PI / 2).translate(0, 0.25, L * 1.9), wakeMat); wake.frustumCulled = false; g.add(wake);
        this.ctx.scene.add(g);
        this.boats.push({ g, wake, z0, z1, z: z0 + r() * (z1 - z0), dir: r() < 0.5 ? 1 : -1, speed: kind === 2 ? 2.6 + r() : 4 + r() * 2, off: (r() * 2 - 1) * 0.32, ph: r() * 10, sink: 0, kind });
      }
    }
    // mist banks that gather over the river mouth at dawn
    const cv = document.createElement("canvas"); cv.width = cv.height = 128; const g = cv.getContext("2d")!; const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, "rgba(235,240,245,0.9)"); gr.addColorStop(1, "rgba(235,240,245,0)"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(cv);
    for (let i = 0; i < 26; i++) {
      const z = 330 + r() * 230, hw = riverHW(z), x = riverX(z) + (r() * 2 - 1) * (hw + 50);
      const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0, fog: false }), s = new THREE.Sprite(mat); s.scale.set(150 + r() * 160, 40 + r() * 30, 1); s.position.set(x, 7 + r() * 7, z); s.renderOrder = 5; ctx.scene.add(s);
      this.mist.push({ s, base: 0.12 + r() * 0.2, ph: r() * 6, x, z });
    }
  }

  update(dt: number) {
    const c = this.ctx; this.t += dt; const storm = c.env.storm, hour = c.env.hour;
    for (const b of this.boats) {
      const hw = riverHW(b.z), x = riverX(b.z) + b.off * hw, dz = riverX(b.z + 2) - riverX(b.z - 2);
      const flooded = c.flood.active && c.flood.depthAt(x, b.z) > 3.5;
      if (flooded && b.sink < 1) { b.sink = Math.min(1, b.sink + dt * 0.15); if (b.sink === 1) b.g.visible = false; }
      const slow = storm > 0.55 ? 0.15 : 1, sp = b.speed * slow * (1 - b.sink);
      b.z += b.dir * sp * dt; if (b.z > b.z1) { b.z = b.z1; b.dir = -1; } else if (b.z < b.z0) { b.z = b.z0; b.dir = 1; }
      const rock = Math.sin(this.t * (1.1 + storm * 1.5) + b.ph) * (0.015 + storm * 0.1) + b.sink * 0.5, bob = Math.sin(this.t * 1.7 + b.ph) * (0.1 + storm * 0.5);
      b.g.position.set(x, surf(b.z) + 0.15 + bob - b.sink * 3.5, b.z);
      // bow points along the flow direction, following the bend of the river
      b.g.rotation.order = "YXZ"; b.g.rotation.set(rock, Math.atan2(-(dz / 4) * b.dir, -b.dir), rock * 0.6);
      b.wake.visible = sp > 0.6; (b.wake.material as THREE.MeshBasicMaterial).opacity = Math.min(0.55, sp * 0.1);
    }
    const dawn = sstep(3.5, 6.5, hour) * (1 - sstep(8, 10.5, hour)), mistK = Math.max(0.12, dawn) + storm * 0.25;
    for (const m of this.mist) { const mat = m.s.material as THREE.SpriteMaterial; mat.opacity = m.base * mistK * (0.85 + 0.15 * Math.sin(this.t * 0.2 + m.ph)); m.s.position.x = m.x + Math.sin(this.t * 0.03 + m.ph) * 14; }
  }
  reset() { for (const b of this.boats) { b.sink = 0; b.g.visible = true; } }
}
