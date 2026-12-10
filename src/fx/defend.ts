import * as THREE from "three";
import type { Ctx } from "../core";
import { CELL, HALF, SIM_N } from "../config";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "../render/landmarks";
import { U } from "../render/shared";

export type DefKind = "sandbag" | "firebreak" | "siren" | "crew" | "fire" | "police" | "hospital";
const COST: Record<DefKind, number> = { sandbag: 15, firebreak: 20, siren: 10, crew: 25, fire: 30, police: 25, hospital: 35 };
const LABEL: Record<DefKind, string> = { sandbag: "Sandbag walls", firebreak: "Firebreaks", siren: "Warning sirens", crew: "Rapid-response crews", fire: "Fire stations", police: "Police stations", hospital: "Hospitals" };
interface Item { kind: DefKind; x: number; z: number; g: THREE.Group; cells: [number, number][]; engaged: boolean; st?: unknown; light?: THREE.Mesh; lightMat?: THREE.MeshBasicMaterial }

/**
 * Defend mode: spend a budget on sandbag walls, firebreaks, warning sirens and crew bases BEFORE a disaster.
 * Each defence has a real effect in the simulation, and the aftermath report estimates how many people it protected.
 */
export class Defend {
  readonly group = new THREE.Group(); readonly total = 100; items: Item[] = [];
  alerted = 0; private credits: Record<DefKind, number> = { sandbag: 0, firebreak: 0, siren: 0, crew: 0, fire: 0, police: 0, hospital: 0 }; private t = 0; private scan = 0; private origBed = new Map<number, number>();
  constructor(private ctx: Ctx, private peopleScale: number) {
    ctx.scene.add(this.group);
    ctx.fires.shield = (x, z) => { for (const it of this.items) if (it.kind === "firebreak" && Math.hypot(it.x - x, it.z - z) < 62) return true; return false; };
  }
  get spent() { return this.items.reduce((s, i) => s + COST[i.kind], 0); }
  get left() { return this.total - this.spent; }
  get bases() { return this.items.filter((i) => i.kind === "crew"); }
  sirenAt(x: number, z: number) { for (const it of this.items) if (it.kind === "siren" && Math.hypot(it.x - x, it.z - z) < 400) return true; return false; }
  markers() { const col: Record<DefKind, string> = { sandbag: "#d9c36a", firebreak: "#ff9ad5", siren: "#ffd400", crew: "#7dffb0", fire: "#ff5a3c", police: "#5b8cff", hospital: "#ffffff" }; return this.items.map((i) => ({ x: i.x, z: i.z, c: col[i.kind], r: 3 })); }
  credit(kind: DefKind, n: number) { this.credits[kind] += n; }

  place(kind: DefKind, x: number, z: number) {
    const c = this.ctx;
    if (COST[kind] > this.left) { c.banner("Not enough budget", 1400); return false; }
    if (groundY(x, z) < 0.6) { c.banner("Build on dry land", 1400); return false; }
    const y = groundY(x, z), g = new THREE.Group(); g.position.set(x, y, z); const it: Item = { kind, x, z, g, cells: [], engaged: false };
    if (kind === "sandbag") this.buildSandbags(it);
    else if (kind === "firebreak") this.buildFirebreak(it);
    else if (kind === "siren") this.buildSiren(it);
    else if (kind === "crew") this.buildCrew(it);
    else this.buildStation(it);
    g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.scale.setScalar(0.01); g.userData.pop = 0; this.group.add(g); this.items.push(it);
    c.audio.crash(0.15); c.banner(`${LABEL[kind].replace(/s$/, "")} built`, 1100);
    return true;
  }

  private buildSandbags(it: Item) {
    const parts: THREE.BufferGeometry[] = [], L = 84;
    for (let layer = 0; layer < 3; layer++) for (let k = 0; k < L / 1.7; k++) { const x = -L / 2 + k * 1.7 + (layer & 1) * 0.85, w = 1.6 + Math.random() * 0.2; parts.push(paint(box(w, 0.75, 1.1 + Math.random() * 0.15, x, layer * 0.72, (Math.random() - 0.5) * 0.15 + (layer === 2 ? 0 : (layer ? 0.1 : -0.1))), ["#c9b27a", "#bfa468", "#d3bc86"][(k + layer) % 3]));
    }
    it.g.add(new THREE.Mesh(merge(parts), vcMat()));
    // raise the flood-sim bed under the wall
    const sim = this.ctx.flood, cj = Math.floor((it.z + HALF) / CELL), ci0 = Math.floor((it.x - L / 2 + HALF) / CELL), ci1 = Math.floor((it.x + L / 2 + HALF) / CELL);
    for (let i = ci0; i <= ci1; i++) for (const j of [cj]) { if (i < 0 || i >= SIM_N || j < 0 || j >= SIM_N) continue; const k = j * SIM_N + i; if (!this.origBed.has(k)) this.origBed.set(k, sim.bed[k]); sim.bed[k] += 2.4; it.cells.push([i, j]); }
  }
  private buildFirebreak(it: Item) {
    const ring = new THREE.Mesh(new THREE.RingGeometry(55, 62, 72).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff7aa8, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 }));
    ring.position.y = 0.6; ring.renderOrder = 3; it.g.add(ring);
    const post = new THREE.Mesh(merge([paint(box(0.5, 9, 0.5, 0, 0, 0), "#aab4bc"), paint(box(5, 3, 0.3, 2.5, 6, 0), "#ff5a7a")]), vcMat()); it.g.add(post);
    // retardant dashes just inside the ring
    const d: THREE.BufferGeometry[] = []; for (let k = 0; k < 36; k++) { const a = (k / 36) * Math.PI * 2, bx = Math.cos(a) * 58.5, bz = Math.sin(a) * 58.5; d.push(paint(box(5, 0.3, 1.8, 0, 0, 0).rotateY(-a).translate(bx, 0.7, bz), "#ffd0de")); }
    it.g.add(new THREE.Mesh(merge(d), new THREE.MeshBasicMaterial({ vertexColors: true })));
  }
  private buildSiren(it: Item) {
    it.g.add(new THREE.Mesh(merge([paint(box(2.4, 1, 2.4, 0, 0, 0), "#8793a0"), paint(box(0.7, 22, 0.7, 0, 1, 0), "#cdd4d9"), paint(box(5, 0.5, 0.5, 0, 14, 0), "#cdd4d9"), paint(box(2.4, 1.6, 2.4, 0, 21, 0), "#ffb400")]), vcMat()));
    const mat = new THREE.MeshBasicMaterial({ color: 0xff7a00, toneMapped: false }); const l = new THREE.Mesh(new THREE.SphereGeometry(1.4, 10, 8), mat); l.position.y = 24; it.g.add(l); it.light = l; it.lightMat = mat;
    const rng = new THREE.Mesh(new THREE.RingGeometry(398, 400, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffd400, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide })); rng.position.y = 1; rng.renderOrder = 3; it.g.add(rng);
  }
  /** a player-built fire, police or hospital station that joins the real dispatch network */
  private buildStation(it: Item) {
    const col = it.kind === "fire" ? "#c9363a" : it.kind === "police" ? "#2f5fb0" : "#f3f6f8", acc = it.kind === "hospital" ? "#e23b3b" : "#f3f6f8";
    it.g.add(new THREE.Mesh(merge([paint(box(28, 9, 17, 0, 0, 0), col), paint(box(28.4, 1.2, 17.4, 0, 9, 0), "#3a4651"), paint(box(10, 6.5, 0.4, -7, 0, 8.6), "#2b363f"), paint(box(10, 6.5, 0.4, 7, 0, 8.6), "#2b363f"), paint(box(4, 4, 0.5, 0, 11, 0), acc), ...(it.kind === "hospital" ? [paint(box(1.2, 3.4, 0.6, 0, 11.3, 0.3), "#e23b3b"), paint(box(3.4, 1.2, 0.6, 0, 12.4, 0.3), "#e23b3b")] : []), paint(box(0.5, 12, 0.5, 11, 9, -6), "#cdd4d9")]), vcMat()));
    const civic = this.ctx.sys.civic;
    if (civic) { const st = { kind: it.kind, name: `Player ${it.kind} station`, x: it.x, z: it.z, door: { x: it.x, z: it.z + 12 }, color: col, hw: 14, hd: 9, player: true }; civic.stations.push(st); it.st = st; }
  }
  private buildCrew(it: Item) {
    it.g.add(new THREE.Mesh(merge([paint(box(30, 9, 18, 0, 0, 0), "#e6eaee"), paint(box(30.4, 2, 18.4, 0, 6, 0), "#c9363a"), paint(box(11, 7, 0.4, -7, 0, 9.1), "#2f3b46"), paint(box(11, 7, 0.4, 8, 0, 9.1), "#2f3b46"), paint(box(0.4, 16, 0.4, 13, 9, 7), "#cdd4d9"), paint(box(4.5, 2.6, 0.2, 15.4, 21, 7), "#7dffb0"), paint(box(6, 0.4, 6, 0, 9, 0), "#8793a0")]), vcMat()));
  }

  clear() {
    const sim = this.ctx.flood; for (const [k, v] of this.origBed) sim.bed[k] = v; this.origBed.clear();
    for (const it of this.items) { if (it.st) { const cv = this.ctx.sys.civic, k = cv.stations.indexOf(it.st); if (k >= 0) cv.stations.splice(k, 1); } this.group.remove(it.g); it.g.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) m.geometry.dispose(); }); }
    this.items = []; this.resetRun();
  }
  /** called when the city is rebuilt: keep the defences, forget what they did */
  resetRun() { this.alerted = 0; this.credits = { sandbag: 0, firebreak: 0, siren: 0, crew: 0, fire: 0, police: 0, hospital: 0 }; for (const it of this.items) it.engaged = false; }

  update(dt: number) {
    const c = this.ctx; this.t += dt;
    for (const it of this.items) {
      const g = it.g; if (g.userData.pop < 1) { g.userData.pop = Math.min(1, g.userData.pop + dt * 2.2); const e = g.userData.pop; g.scale.setScalar(1 - Math.pow(1 - e, 3) * Math.cos(e * 9) * 0.0 + 0.0 * e); g.scale.setScalar(Math.max(0.01, 1 - Math.pow(1 - e, 3))); }
      if (it.lightMat) it.lightMat.color.setRGB(1, 0.35, 0).multiplyScalar(Math.sin(this.t * 7) > 0 ? 1.6 : 0.25);
    }
    this.scan -= dt; if (this.scan > 0) return; this.scan = 1;
    const active = c.stats.burning > 0 || c.flood.active; if (!active) return;
    for (const it of this.items) {
      if (it.engaged) continue;
      if (it.kind === "sandbag" && c.flood.depthAt(it.x, it.z + 14) > 0.4) it.engaged = true;
      if (it.kind === "firebreak") for (const id of c.fires.near(it.x, it.z, 150)) if (c.fires.fires.has(id) || c.fires.burnt.has(id)) { it.engaged = true; break; }
    }
  }

  /** estimated people protected, per kind (used by the aftermath report) */
  score(): { total: number; lines: [string, number][] } | null {
    if (!this.items.length) return null; const c = this.ctx, per: Record<DefKind, number> = { sandbag: 0, firebreak: 0, siren: 0, crew: 0, fire: 0, police: 0, hospital: 0 };
    for (const it of this.items) {
      if (it.kind === "sandbag" && it.engaged) { let n = 0; for (const id of c.fires.near(it.x, it.z - 70, 130)) { const b = c.city.buildings[id]; if (Math.abs(b.x - it.x) < 80 && b.z < it.z && b.z > it.z - 190 && c.flood.depthAt(b.x, b.z) < 0.2) n += b.pop; } per.sandbag += Math.round(n * 0.6); }
      if (it.kind === "firebreak" && it.engaged) { let n = 0; for (const id of c.fires.near(it.x, it.z, 62)) { const b = c.city.buildings[id]; if (!c.fires.burnt.has(id) && !c.fires.fires.has(id) && c.view.state[id].collapse === 0) n += b.pop; } per.firebreak += Math.round(n * 0.5); }
    }
    per.siren = Math.round(this.alerted * this.peopleScale * 0.3); per.crew = Math.round(this.credits.crew); per.fire = Math.round(this.credits.fire); per.police = Math.round(this.credits.police); per.hospital = Math.round(this.credits.hospital);
    const lines = (Object.keys(per) as DefKind[]).filter((k) => this.items.some((i) => i.kind === k)).map((k) => [LABEL[k], per[k]] as [string, number]);
    return { total: lines.reduce((s, l) => s + l[1], 0), lines };
  }
  reset() { this.resetRun(); }
}
void U;
