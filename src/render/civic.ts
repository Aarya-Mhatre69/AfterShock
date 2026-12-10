import * as THREE from "three";
import type { Ctx } from "../core";
import { groundY } from "../world/terrain";
import { box, paint, vcMat, merge } from "./landmarks";

export type StationKind = "hq" | "fire" | "police" | "hospital" | "hall";
export interface Station { kind: StationKind; name: string; x: number; z: number; /** where vehicles roll out */ door: { x: number; z: number }; color: string; hw: number; hd: number }

/** City blocks kept clear for the civic campus (see config.RESERVE). */
export const CIVIC_SITES: Record<StationKind, { x: number; z: number }[]> = {
  hall: [{ x: 126, z: 113 }], hq: [{ x: 216, z: 113 }],
  // services are spread across the whole city so every district has one nearby
  fire: [{ x: -330, z: 215 }, { x: 613, z: 315 }, { x: 302, z: -388 }],
  police: [{ x: -136, z: -94 }, { x: 613, z: 415 }, { x: 785, z: 113 }],
  hospital: [{ x: 302, z: -283 }, { x: -330, z: 10 }, { x: 880, z: 215 }],
};

const gy = (x: number, z: number) => Math.max(0, groundY(x, z));
const sign = (text: string, w: number, h: number, bg: string, fg = "#ffffff", sub = "") => {
  const cv = document.createElement("canvas"); cv.width = 512; cv.height = Math.max(32, Math.round((512 * h) / w)); const c = cv.getContext("2d")!;
  c.fillStyle = bg; c.fillRect(0, 0, cv.width, cv.height); c.fillStyle = fg; c.textAlign = "center"; c.textBaseline = "middle";
  const fs = Math.round(cv.height * (sub ? 0.5 : 0.62)); c.font = `700 ${fs}px sans-serif`; c.fillText(text, cv.width / 2, cv.height * (sub ? 0.34 : 0.52), cv.width * 0.94);
  if (sub) { c.font = `600 ${Math.round(cv.height * 0.26)}px sans-serif`; c.globalAlpha = 0.85; c.fillText(sub, cv.width / 2, cv.height * 0.76, cv.width * 0.94); }
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t }));
};
const cross = () => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 128; const c = cv.getContext("2d")!; c.fillStyle = "#f4f7f8"; c.fillRect(0, 0, 128, 128); c.fillStyle = "#d8262c"; c.fillRect(48, 16, 32, 96); c.fillRect(16, 48, 96, 32);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
};
const helipadTex = () => {
  const cv = document.createElement("canvas"); cv.width = cv.height = 256; const c = cv.getContext("2d")!; c.fillStyle = "#3d4650"; c.fillRect(0, 0, 256, 256); c.strokeStyle = "#f2c230"; c.lineWidth = 8; c.beginPath(); c.arc(128, 128, 112, 0, 6.283); c.stroke();
  c.fillStyle = "#f4f7f8"; c.font = "700 150px sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText("H", 128, 138);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
};

/**
 * The civic campus: Disaster Management Center (with roof helipad), fire station, police station, hospital and City Hall.
 * Rescue helicopters lift off from the helipad; fire trucks, ambulances and police cars roll out of their own stations.
 */
export class Civic {
  readonly group = new THREE.Group();
  readonly stations: Station[] = []; helipad = { x: 0, y: 0, z: 0 }; readonly pads: { x: number; y: number; z: number }[] = [];
  private rects: { x: number; z: number; hw: number; hd: number; top: number }[] = [];
  private dish = new THREE.Group(); private beacons: { m: THREE.MeshBasicMaterial; phase: number; hue: "red" | "blue" | "mix" }[] = []; private flag = new THREE.Group(); private flagY = 0;
  private t = 0; private declared = false; private bcT = 30; private bcN = 0; private flagLow = 0; private flagBase = 0; private flagPole = 0;

  constructor(private c: Ctx) {
    const S = CIVIC_SITES; this.hq(S.hq[0].x, S.hq[0].z); this.hall(S.hall[0].x, S.hall[0].z); S.fire.forEach((q, i) => this.fire(q.x, q.z, i + 1)); S.police.forEach((q, i) => this.police(q.x, q.z, i + 1)); S.hospital.forEach((q, i) => this.hospital(q.x, q.z, i + 1)); c.scene.add(this.group);
  }

  private padY(x: number, z: number, hw: number, hd: number) { let lo = 1e9, hi = -1e9; for (const a of [-hw, 0, hw]) for (const b of [-hd, 0, hd]) { const g = gy(x + a, z + b); lo = Math.min(lo, g); hi = Math.max(hi, g); } return { lo, hi }; }
  private place(geos: THREE.BufferGeometry[], extra: THREE.Object3D[] = []) { const m = new THREE.Mesh(merge(geos), vcMat()); m.castShadow = true; m.receiveShadow = true; this.group.add(m); extra.forEach((o) => this.group.add(o)); return m; }
  private pad(x: number, z: number, hw: number, hd: number, col = "#a9afb5") { const { lo, hi } = this.padY(x, z, hw, hd); return { y: hi + 0.25, g: paint(box(hw * 2, hi - lo + 1.75, hd * 2, x, lo - 1.5, z), col) }; }
  private beacon(x: number, y: number, z: number, hue: "red" | "blue" | "mix", s = 0.9) {
    const m = new THREE.MeshBasicMaterial({ color: 0x333333, toneMapped: false }); const o = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 8), m); o.position.set(x, y, z); this.group.add(o); this.beacons.push({ m, phase: Math.random() * 6, hue }); return o;
  }
  private car(x: number, y: number, z: number, body: string, stripe: string, yaw = 0) {
    const g = merge([paint(box(4.6, 1.1, 2, 0, 0.3, 0), body), paint(box(2.5, 0.9, 1.8, -0.2, 1.4, 0), "#1f2a33"), paint(box(4.62, 0.3, 2.02, 0, 0.8, 0), stripe), paint(box(0.4, 0.3, 1.2, -0.2, 2.3, 0), "#2a6bff")]);
    g.rotateY(yaw); g.translate(x, y, z); return g;
  }
  private station(kind: StationKind, name: string, door: { x: number; z: number }, color: string, hw: number, hd: number, x: number, z: number): Station { const s = { kind, name, x, z, door, color, hw, hd }; this.stations.push(s); return s; }

  // ---------------------------------------------------------------- Disaster Management Center
  private hq(x: number, z: number) {
    const P = this.pad(x, z, 34, 40, "#9aa2aa"), y = P.y, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(46, 14, 30, x, y, z - 4), "#3b4856"), paint(box(46.2, 4.2, 30.2, x, y + 4.5, z - 4), "#6aaed6"), paint(box(48, 1, 32, x, y + 14, z - 4), "#252d35"));
    g.push(paint(box(17, 15, 17, x - 11, y + 15, z - 6), "#46576a"), paint(box(17.2, 3.6, 17.2, x - 11, y + 21, z - 6), "#6aaed6"), paint(box(18, 1, 18, x - 11, y + 30, z - 6), "#252d35"));
    g.push(paint(box(22, 1.2, 20, x + 11, y + 15, z - 4), "#59636e"));
    g.push(paint(box(14, 0.6, 6, x, y, z + 15), "#d6dadd"), paint(box(0.7, 4.4, 0.7, x - 6.5, y, z + 17.5), "#8a939b"), paint(box(0.7, 4.4, 0.7, x + 6.5, y, z + 17.5), "#8a939b"), paint(box(14, 0.5, 6, x, y + 4.4, z + 15), "#c9352f"));
    g.push(paint(box(0.7, 28, 0.7, x - 11, y + 31, z - 6), "#c9d0d6"));
    g.push(this.car(x - 24, y, z + 28, "#e9edf0", "#d6a21d"), this.car(x + 22, y, z + 30, "#c9352f", "#f2f4f5"));
    this.place(g);
    const s = sign("DISASTER MANAGEMENT CENTER", 30, 3.4, "#14202c", "#ffd24a", "emergency operations"); s.position.set(x, y + 11.5, z + 11.08); this.group.add(s);
    // helipad on the roof
    const hp = new THREE.Mesh(new THREE.CircleGeometry(8.4, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: helipadTex(), roughness: 0.8 })); hp.position.set(x + 11, y + 16.25, z - 4); this.group.add(hp);
    this.helipad = { x: x + 11, y: y + 16.5, z: z - 4 }; this.pads.push(this.helipad);
    for (const [a, b] of [[-9.5, -9.5], [9.5, -9.5], [-9.5, 9.5], [9.5, 9.5]]) this.beacon(x + 11 + a, y + 16.4, z - 4 + b, "blue", 0.3);
    // radar dish
    const dish = new THREE.Mesh(new THREE.SphereGeometry(3.2, 16, 8, 0, Math.PI * 2, 0, 1.1).rotateX(Math.PI / 2.4), new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.4, side: THREE.DoubleSide }));
    this.dish.add(dish, new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 3.4).translate(0, 1.7, 0), new THREE.MeshStandardMaterial({ color: 0x8a939b }))); this.dish.position.set(x - 6, y + 31.5, z - 6); this.group.add(this.dish);
    this.beacon(x - 11, y + 59.4, z - 6, "red", 1.0);
    this.station("hq", "Disaster Management Center", { x, z: z + 12 }, "#ffd24a", 24, 17, x, z); this.rects.push({ x, z: z - 4, hw: 24, hd: 16, top: y + 14 });
  }

  // ---------------------------------------------------------------- Fire station
  private fire(x: number, z: number, n: number) {
    const P = this.pad(x, z, 34, 36, "#9ca3a9"), y = P.y, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(46, 13, 24, x, y, z - 4), "#b63a34"), paint(box(46.2, 1.6, 24.2, x, y + 8.8, z - 4), "#f1f3f4"), paint(box(48, 1, 26, x, y + 13, z - 4), "#3a4047"));
    for (const dx of [-14, 0, 14]) g.push(paint(box(9.4, 8.6, 0.5, x + dx, y, z + 8.1), "#2b3138"), paint(box(9.9, 0.7, 0.7, x + dx, y + 8.7, z + 8.2), "#f1f3f4"));
    g.push(paint(box(7, 26, 7, x + 28, y, z - 6), "#a8332e"), paint(box(7.6, 1, 7.6, x + 28, y + 26, z - 6), "#3a4047"), paint(box(3, 4, 0.5, x + 28, y + 17, z - 2.4), "#26323d"));
    g.push(paint(box(22, 0.3, 14, x, y, z + 18), "#6f7780"));
    this.place(g);
    const s = sign("FIRE STATION", 24, 3, "#b63a34", "#ffffff", "engine company 1"); s.position.set(x, y + 11.2, z + 8.12); this.group.add(s);
    this.beacon(x + 28, y + 27.4, z - 6, "red", 1.0); this.beacon(x - 23.5, y + 13.9, z + 7, "red", 0.5); this.beacon(x + 23.5, y + 13.9, z + 7, "red", 0.5);
    this.station("fire", `Fire Station ${n}`, { x: x - 14, z: z + 24 }, "#ff5040", 24, 14, x, z); this.rects.push({ x, z: z - 4, hw: 24, hd: 13, top: y + 13 }, { x: x + 28, z: z - 6, hw: 4, hd: 4, top: y + 26 });
  }

  // ---------------------------------------------------------------- Police station
  private police(x: number, z: number, n: number) {
    const P = this.pad(x, z, 34, 36, "#9ca3a9"), y = P.y, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(40, 12, 24, x, y, z - 6), "#2f4560"), paint(box(40.2, 1.4, 24.2, x, y + 7, z - 6), "#dfe6ec"), paint(box(41, 1, 25, x, y + 12, z - 6), "#232c36"));
    g.push(paint(box(8, 3, 4, x, y, z + 7), "#dfe6ec"), paint(box(9, 0.5, 5, x, y + 3, z + 7), "#2f4560"), paint(box(10, 7.5, 0.5, x + 14, y, z + 6.1), "#2b3138"));
    g.push(paint(box(6, 4, 6, x - 12, y + 13, z - 8), "#3a5470"), paint(box(0.5, 10, 0.5, x - 12, y + 17, z - 8), "#c9d0d6"));
    for (let i = 0; i < 4; i++) g.push(this.car(x - 18 + i * 6.5, y, z + 20, "#f2f5f7", "#1b4fb5", Math.PI / 2));
    this.place(g);
    const s = sign("POLICE", 18, 3, "#1b3a66", "#ffffff", "precinct 7"); s.position.set(x - 3, y + 10, z + 6.12); this.group.add(s);
    this.beacon(x - 1, y + 13.6, z - 6, "mix", 0.9); this.beacon(x + 1, y + 13.6, z - 6, "mix", 0.9); this.beacon(x - 12, y + 22.4, z - 8, "blue", 0.6);
    this.station("police", `Police Station ${n}`, { x: x + 14, z: z + 14 }, "#4a8dff", 20, 14, x, z); this.rects.push({ x, z: z - 6, hw: 20, hd: 12, top: y + 12 });
  }

  // ---------------------------------------------------------------- Hospital
  private hospital(x: number, z: number, n: number) {
    const P = this.pad(x, z, 34, 40, "#a8aeb4"), y = P.y, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(42, 18, 26, x - 4, y, z - 4), "#eef2f4"), paint(box(42.2, 3, 26.2, x - 4, y + 4, z - 4), "#7db9d8"), paint(box(42.2, 3, 26.2, x - 4, y + 10, z - 4), "#7db9d8"), paint(box(43, 1, 27, x - 4, y + 18, z - 4), "#c9d0d6"));
    g.push(paint(box(14, 30, 18, x + 17, y, z - 8), "#e6ecef"), paint(box(14.2, 2.6, 18.2, x + 17, y + 8, z - 8), "#7db9d8"), paint(box(14.2, 2.6, 18.2, x + 17, y + 16, z - 8), "#7db9d8"), paint(box(14.2, 2.6, 18.2, x + 17, y + 24, z - 8), "#7db9d8"), paint(box(15, 1, 19, x + 17, y + 30, z - 8), "#c9d0d6"));
    g.push(paint(box(16, 0.6, 8, x - 10, y + 5, z + 12), "#d8262c"), paint(box(0.7, 5, 0.7, x - 17, y, z + 15), "#8a939b"), paint(box(0.7, 5, 0.7, x - 3, y, z + 15), "#8a939b"));
    g.push(this.car(x - 10, y, z + 24, "#f4f6f7", "#d8262c", Math.PI / 2), this.car(x + 4, y, z + 28, "#f4f6f7", "#d8262c", Math.PI / 2));
    this.place(g);
    const s = sign("HOSPITAL", 22, 3, "#f4f7f8", "#c3262c", "emergency dept."); s.position.set(x - 4, y + 15, z + 9.12); this.group.add(s);
    const cm = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), new THREE.MeshBasicMaterial({ map: cross() })); cm.position.set(x + 17, y + 22.5, z + 1.12); this.group.add(cm);
    const cr = new THREE.Mesh(new THREE.PlaneGeometry(12, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: cross() })); cr.position.set(x - 4, y + 18.6, z - 4); this.group.add(cr);
    const hp = new THREE.Mesh(new THREE.CircleGeometry(5.6, 32).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: helipadTex(), roughness: 0.8 })); hp.position.set(x + 17, y + 30.6, z - 8); this.group.add(hp); this.pads.push({ x: x + 17, y: y + 31, z: z - 8 });
    this.beacon(x + 17, y + 31.2, z - 13.5, "red", 0.6);
    this.station("hospital", `Hospital ${n}`, { x: x - 10, z: z + 17 }, "#ffffff", 24, 16, x, z); this.rects.push({ x: x - 4, z: z - 4, hw: 21, hd: 13, top: y + 18 }, { x: x + 17, z: z - 8, hw: 7, hd: 9, top: y + 30 });
  }

  // ---------------------------------------------------------------- City Hall / Mayor
  private hall(x: number, z: number) {
    const P = this.pad(x, z, 30, 38, "#b9b6ab"), y = P.y, g: THREE.BufferGeometry[] = [P.g];
    g.push(paint(box(42, 13, 24, x, y + 1.4, z - 8), "#e7e1d1"), paint(box(43, 1.2, 25, x, y + 14.4, z - 8), "#cfc8b5"), paint(box(30, 1.4, 11, x, y, z + 11), "#d7d1c0"), paint(box(26, 1.4, 9, x, y + 1.4, z + 11.5), "#dcd6c6"));
    for (let i = 0; i < 6; i++) g.push(new THREE.CylinderGeometry(0.85, 0.95, 11.4, 12).translate(x - 11 + i * 4.4, y + 2.8 + 5.7, z + 6.6), new THREE.CylinderGeometry(1.15, 1.15, 0.7, 12).translate(x - 11 + i * 4.4, y + 14.3, z + 6.6)); // columns
    for (let k = 0; k < g.length; k++) if (!g[k].attributes.color) paint(g[k], "#f1ecdd");
    g.push(paint(box(27, 1, 8, x, y + 14.1, z + 6.8), "#e2dccb"));
    const tri = new THREE.Shape(); tri.moveTo(-13.5, 0); tri.lineTo(13.5, 0); tri.lineTo(0, 4.6); tri.closePath(); const ped = new THREE.ExtrudeGeometry(tri, { depth: 1.8, bevelEnabled: false }).translate(x, y + 15.1, z + 9.7); g.push(paint(ped.toNonIndexed(), "#ebe5d4"));
    g.push(paint(new THREE.CylinderGeometry(7.2, 7.8, 4, 20).translate(x, y + 17.2, z - 8), "#ddd6c4"), paint(new THREE.SphereGeometry(7, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 19.2, z - 8), "#6f9c8e"), paint(new THREE.CylinderGeometry(0.25, 0.4, 7).translate(x, y + 29.8, z - 8), "#d9b94a"), paint(new THREE.SphereGeometry(0.7, 8, 6).translate(x, y + 33.6, z - 8), "#d9b94a"));
    // flag pole in the forecourt
    const poleX = x + 20, poleZ = z + 22; g.push(paint(new THREE.CylinderGeometry(0.22, 0.28, 22).translate(poleX, y + 11, poleZ), "#d2d6da"), paint(new THREE.SphereGeometry(0.5, 8, 6).translate(poleX, y + 22.3, poleZ), "#d9b94a"));
    this.place(g.map((q) => (q.index ? q.toNonIndexed() : q)));
    const s = sign("CITY HALL", 20, 2.6, "#e7e1d1", "#2c3a4a", "office of the mayor"); s.position.set(x, y + 12.8, z + 4.1); this.group.add(s);
    this.flag.add(new THREE.Mesh(new THREE.PlaneGeometry(6, 3.6).translate(3, 0, 0), new THREE.MeshStandardMaterial({ color: 0xc23a3a, side: THREE.DoubleSide, roughness: 0.8 })), new THREE.Mesh(new THREE.PlaneGeometry(2.4, 3.6).translate(1.2, 0, 0.01), new THREE.MeshStandardMaterial({ color: 0x23406e, side: THREE.DoubleSide, roughness: 0.8 })));
    this.flag.position.set(poleX + 0.3, y + 19.6, poleZ); this.flagBase = y + 19.6; this.flagY = y + 19.6; this.flagPole = y; this.group.add(this.flag);
    this.station("hall", "City Hall", { x, z: z + 24 }, "#e0c46a", 21, 21, x, z); this.rects.push({ x, z: z - 8, hw: 21, hd: 12, top: y + 15 });
  }

  /** street-level collision with the campus buildings */
  blocked(x: number, z: number) { for (const r of this.rects) if (Math.abs(x - r.x) < r.hw + 1 && Math.abs(z - r.z) < r.hd + 1) return true; return false; }
  roofAt(x: number, z: number) { let h = 0; for (const r of this.rects) if (Math.abs(x - r.x) < r.hw + 0.5 && Math.abs(z - r.z) < r.hd + 0.5) h = Math.max(h, r.top); return h; }
  get(kind: StationKind) { return this.stations.find((s) => s.kind === kind)!; }
  /** the closest station of a kind to a point */
  nearest(kind: StationKind, x: number, z: number) { let b: Station | null = null, bd = 1e12; for (const s of this.stations) if (s.kind === kind) { const d = (s.x - x) ** 2 + (s.z - z) ** 2; if (d < bd) { bd = d; b = s; } } return b!; }
  pois() { return this.stations.filter((s) => s.kind === "hq" || s.kind === "hall").map((s) => ({ x: s.x, z: s.z })); }
  markers() { return this.stations.map((s) => ({ x: s.x, z: s.z, c: s.color, r: 3.4 })); }

  update(dt: number, active: boolean) {
    const c = this.c; this.t += dt;
    if (active && !this.declared) { this.declared = true; c.banner("STATE OF EMERGENCY DECLARED", 2400); c.log("Mayor declares a state of emergency; Disaster Management Center activated", "alert"); }
    this.dish.rotation.y += dt * (active ? 1.6 : 0.5);
    if (active && this.declared) { this.bcT -= dt; if (this.bcT <= 0) { this.bcT = 42; this.broadcast(); } }
    if (!active) this.bcT = 12;
    const fast = active ? 3.2 : 0.45;
    for (const b of this.beacons) {
      const ph = (this.t * fast + b.phase * (active ? 0 : 1)) % 1, on = active ? ph < 0.5 : ph < 0.12;
      const alt = Math.floor(this.t * fast * 2 + b.phase) & 1;
      if (b.hue === "red") b.m.color.setRGB(on ? 3 : 0.25, on ? 0.15 : 0.04, on ? 0.1 : 0.04);
      else if (b.hue === "blue") b.m.color.setRGB(on ? 0.2 : 0.04, on ? 0.6 : 0.06, on ? 3 : 0.2);
      else b.m.color.copy(alt ? new THREE.Color(3, 0.15, 0.1) : new THREE.Color(0.2, 0.6, 3)).multiplyScalar(active ? 1 : 0.15);
    }
    // flag waves; half-mast during a crisis with casualties
    this.flagLow += (((c.stats.casualties > 0 || c.stats.collapsed > 30) ? 1 : 0) - this.flagLow) * Math.min(1, dt * 0.4);
    this.flag.position.y = this.flagBase - this.flagLow * 8; this.flag.rotation.y = Math.sin(this.t * 2.4) * 0.18; this.flag.scale.x = 1 + Math.sin(this.t * 5) * 0.04;
  }
  /** emergency broadcast: PA chime plus a message chosen from what is actually happening */
  private broadcast() {
    const c = this.c, msgs: string[] = [];
    if (c.stats.burning > 5) msgs.push("Fires reported. Stay clear of smoke and follow crew instructions");
    if (c.flood.active) msgs.push("Flooding in low-lying streets. Move to higher ground");
    if (c.sys.metro?.halted) msgs.push("Metro service suspended until further notice");
    if (c.sys.grid?.zones.length) msgs.push("Power outage in progress. Repair crews are on the way");
    if (c.sys.plume) msgs.push("Toxic cloud reported. Shelter indoors, close windows");
    if (c.stats.collapsed > 10) msgs.push("Evacuation buses are running to the Stadium shelter");
    if (!msgs.length) msgs.push("Emergency services are responding. Stay calm");
    c.audio.start(); c.audio.pa(); c.banner(`CITY HALL BROADCAST · ${msgs[this.bcN++ % msgs.length]}`, 3600);
  }
  reset() { this.declared = false; this.flagLow = 0; this.bcT = 30; this.bcN = 0; }
}
