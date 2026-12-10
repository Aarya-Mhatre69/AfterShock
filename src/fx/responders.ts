import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Ctx } from "../core";
import { HALF } from "../config";
import { groundY } from "../world/terrain";

type Kind = "truck" | "ambulance" | "police" | "repair" | "bus";
interface Unit { kind: Kind; wp: [number, number][]; i: number; x: number; z: number; yaw: number; speed: number; target: number; work: number; idle: number; slot: number; base?: string; ret?: boolean; park?: number; zone?: any; stage?: number; load?: number; px?: number; pz?: number }

const part = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => {
  const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z).toNonIndexed(), col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
  g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g;
};
const truckGeo = () => mergeGeometries([part(8, 2.6, 2.7, 0, 0.9, 0, "#c42a2e"), part(2.4, 2.3, 2.6, 3.2, 1.3, 0, "#c42a2e"), part(1.2, 1, 2.2, 4.2, 2.4, 0, "#26323d"), part(5, 0.5, 0.7, -1, 3.5, 0, "#cfd6db"), part(8.1, 0.35, 2.75, 0, 1.9, 0, "#f2f4f5"), part(8.2, 0.7, 2.6, 0, 0.35, 0, "#15191d")])!;
const ambGeo = () => mergeGeometries([part(5.6, 2.5, 2.3, 0, 0.8, 0, "#f1f4f6"), part(1.9, 1.9, 2.2, 2.8, 0.9, 0, "#f1f4f6"), part(1, 0.9, 2, 3.4, 2.1, 0, "#26323d"), part(5.7, 0.5, 2.35, 0, 1.8, 0, "#c42a2e"), part(5.6, 0.6, 2.2, 0, 0.3, 0, "#15191d")])!;

const polGeo = () => mergeGeometries([part(4.8, 1.2, 2.1, 0, 0.35, 0, "#f2f5f7"), part(2.4, 1, 1.9, -0.3, 1.5, 0, "#1f2a33"), part(4.82, 0.35, 2.12, 0, 0.85, 0, "#1b4fb5"), part(5, 0.5, 2.2, 0, 0.1, 0, "#15191d")])!;

const repGeo = () => mergeGeometries([part(6.6, 2.2, 2.5, 0, 0.9, 0, "#e8892a"), part(2.2, 2.2, 2.4, 2.8, 1.1, 0, "#e8892a"), part(1.2, 0.9, 2.2, 3.4, 2.4, 0, "#26323d"), part(0.5, 5, 0.5, -2.2, 3.1, 0.7, "#cfd6db"), part(5, 0.4, 0.5, -0.2, 7.8, 0.7, "#cfd6db"), part(6.8, 0.6, 2.6, 0, 0.3, 0, "#15191d")])!;
const busGeo = () => mergeGeometries([part(11, 3, 2.6, 0, 0.7, 0, "#f1c40f"), part(11.05, 0.5, 2.62, 0, 1.6, 0, "#1f2a33"), part(11.02, 0.8, 2.62, 0, 2.5, 0, "#f7f9fa"), part(11.2, 0.6, 2.6, 0, 0.2, 0, "#15191d"), part(10.6, 0.3, 2.3, 0, 3.7, 0, "#c9d0d6")])!;

function c2credit(ctx: Ctx, kind: string) { ctx.sys.defend?.credit(kind, 60); }

/** Fire trucks, ambulances and police cars roll out of their own stations (fire house, hospital, precinct) and drive the street grid to the nearest fire / collapsed building. */
export class Responders {
  readonly group = new THREE.Group();
  private units: Unit[] = []; private trucks: THREE.InstancedMesh; private ambs: THREE.InstancedMesh; private cops: THREE.InstancedMesh; private reps: THREE.InstancedMesh; private buses: THREE.InstancedMesh; sheltered = 0; admitted = 0; lowPressure = false; private svcT = 0; private bars: THREE.InstancedMesh;
  private t = 0; private copT = 0; private baseT = 0; private waveT = 0; private armT = 0; private scanT = 0; private busy = new Set<number>(); readonly rescued = new Set<number>();
  private m = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(1, 1, 1); private col = new THREE.Color(); private up = new THREE.Vector3(0, 1, 0);
  private MAX = 8;

  constructor(private ctx: Ctx) {
    const mat = () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 });
    this.trucks = new THREE.InstancedMesh(truckGeo(), mat(), this.MAX); this.ambs = new THREE.InstancedMesh(ambGeo(), mat(), this.MAX); this.cops = new THREE.InstancedMesh(polGeo(), mat(), this.MAX); this.reps = new THREE.InstancedMesh(repGeo(), mat(), this.MAX); this.buses = new THREE.InstancedMesh(busGeo(), mat(), this.MAX);
    this.bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.35, 2.2).translate(0, 0, 0), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), this.MAX * 5);
    for (const m of [this.trucks, this.ambs, this.cops, this.reps, this.buses, this.bars]) { m.count = 0; m.frustumCulled = false; m.castShadow = true; }
    this.bars.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.bars.setColorAt(0, this.col.set(0xff0000));
    this.group.add(this.trucks, this.ambs, this.cops, this.reps, this.buses, this.bars); ctx.scene.add(this.group);
  }

  get count() { return this.units.length; }
  positions(): { x: number; z: number; k: Kind; heading: number }[] { return this.units.map((u) => ({ x: u.x, z: u.z, k: u.kind, heading: Math.atan2(Math.cos(u.yaw), -Math.sin(u.yaw)) })); }

  private route(tx: number, tz: number): [number, number][] {
    const c = this.ctx.city, near = (ls: { pos: number }[], v: number) => ls.reduce((b, l) => (Math.abs(l.pos - v) < Math.abs(b.pos - v) ? l : b), ls[0]);
    const xr = near(c.xs, tx).pos, zr = near(c.zs, tz).pos, east = Math.random() < 0.5, sx = (east ? 1 : -1) * (HALF - 30);
    return [[sx, zr], [xr, zr], [xr, tz]];
  }

  private spawn(kind: Kind, target: number, tx: number, tz: number, base?: { x: number; z: number }) {
    const c = this.ctx.city, near = (ls: { pos: number }[], v: number) => ls.reduce((b, l) => (Math.abs(l.pos - v) < Math.abs(b.pos - v) ? l : b), ls[0]);
    const st = !base ? (this.ctx.sys.civic?.nearest(kind === "truck" ? "fire" : kind === "ambulance" ? "hospital" : "police", tx, tz) as { door: { x: number; z: number } } | undefined) : undefined;
    if (st && (st as { player?: boolean }).player) c2credit(this.ctx, (st as unknown as { kind: string }).kind);
    const wp: [number, number][] = st ? (() => { const d = st.door, zr = near(c.zs, d.z).pos, x1 = near(c.xs, tx).pos; return [[d.x, d.z], [d.x, zr], [x1, zr], [x1, tz]] as [number, number][]; })() : base ? (() => { const x0 = near(c.xs, base.x).pos, z0 = near(c.zs, base.z).pos, x1 = near(c.xs, tx).pos; return [[x0, z0], [x1, z0], [x1, tz]] as [number, number][]; })() : this.route(tx, tz);
    const u: Unit = { kind, wp, i: 1, x: wp[0][0], z: wp[0][1], yaw: 0, speed: 24, target, work: 0, idle: 0, slot: this.units.length, base: base ? `${base.x},${base.z}` : undefined };
    this.units.push(u); if (target >= 0) this.busy.add(target);
  }

  update(dt: number, active: boolean) {
    const c = this.ctx; this.t += dt; this.admitted = Math.max(0, this.admitted - dt * 2.5);
    if (active) this.armT += dt;
    // defence crew bases roll out early and from the base itself
    { const bases = (c.sys.defend?.bases ?? []) as { x: number; z: number }[];
      if (this.armT > 3 && bases.length) { this.baseT -= dt; if (this.baseT <= 0) { this.baseT = 3.5;
        for (const bs of bases) { const key = `${bs.x},${bs.z}`, mine = this.units.filter((u) => u.base === key).length; if (mine >= 2) continue;
          const fid = this.pickFire(bs.x, bs.z), cid = this.pickCollapsed(bs.x, bs.z);
          if (fid >= 0 && this.units.filter((u) => u.kind === "truck").length < this.MAX) { const b = c.city.buildings[fid]; this.spawn("truck", fid, b.x, b.z, bs); }
          else if (cid >= 0 && this.units.filter((u) => u.kind === "ambulance").length < this.MAX) { const b = c.city.buildings[cid]; this.spawn("ambulance", cid, b.x, b.z, bs); } } } } }
    if (this.armT > 9) {
      this.waveT -= dt; this.scanT -= dt;
      if (this.waveT <= 0) {
        this.waveT = 4;
        const nT = this.units.filter((u) => u.kind === "truck").length, nA = this.units.filter((u) => u.kind === "ambulance").length;
        const wantT = Math.min(this.MAX, 2 + Math.floor(c.stats.burning / 10)), wantA = Math.min(this.MAX, 1 + Math.floor(c.stats.collapsed / 20));
        if (nT < wantT) { const id = this.pickFire(); if (id >= 0) { const b = c.city.buildings[id]; this.spawn("truck", id, b.x, b.z); } }
        if (nA < wantA) { const id = this.pickCollapsed(); if (id >= 0) { const b = c.city.buildings[id]; this.spawn("ambulance", id, b.x, b.z); } }
      }
    }
    // police seal off the hazard perimeter, park with lights on, then head home
    if (this.armT > 5 && this.ctx.sys.civic) { this.copT -= dt; if (this.copT <= 0) { this.copT = 5;
      const n = this.units.filter((u) => u.kind === "police").length, want = Math.min(6, 1 + Math.floor(c.stats.collapsed / 35) + Math.floor(c.stats.burning / 25));
      if (n < want) { const e = c.epicenter ?? { x: 60, z: 280 }, a = Math.random() * 6.283, r = 150 + Math.random() * 220; this.spawnCop(e.x + Math.cos(a) * r, e.z + Math.sin(a) * r); } } }
    // utility repair crews and evacuation buses leave from the Command Center and City Hall
    if (this.armT > 8 && this.ctx.sys.civic) { this.svcT -= dt; if (this.svcT <= 0) { this.svcT = 5;
      const grid = c.sys.grid, nR = this.units.filter((u) => u.kind === "repair").length, nB = this.units.filter((u) => u.kind === "bus").length;
      if (grid && nR < 3) { const z = grid.zones.find((q: any) => q.amt > 0.2 && !this.units.some((u) => u.kind === "repair" && u.zone === q)); if (z) this.spawnSvc("repair", c.sys.civic.get("hq").door, z.x, z.z, z); }
      const want = Math.min(3, Math.floor((c.stats.burning + c.stats.collapsed / 3) / 22)); if (nB < want && c.epicenter) { const a = Math.random() * 6.283, r = 110 + Math.random() * 150; this.spawnSvc("bus", c.sys.civic.get("hall").door, c.epicenter.x + Math.cos(a) * r, c.epicenter.z + Math.sin(a) * r); } } }
    // drive / work
    for (let k = this.units.length - 1; k >= 0; k--) {
      const u = this.units[k];
      if (u.i < u.wp.length) {
        const [wx, wz] = u.wp[u.i], dx = wx - u.x, dz = wz - u.z, d = Math.hypot(dx, dz), st = Math.min(d, u.speed * dt);
        if (d > 0.5) { u.x += (dx / d) * st; u.z += (dz / d) * st; const ty = Math.atan2(-dz, dx); let da = ty - u.yaw; da = Math.atan2(Math.sin(da), Math.cos(da)); u.yaw += da * Math.min(1, dt * 6); }
        if (d < 1.5) u.i++;
      } else if (u.kind === "repair") {
        const g = c.sys.grid; if (!u.zone || !g.has(u.zone) || u.zone.amt < 0.02) { this.units.splice(k, 1); continue; }
        u.work += dt; g.repair(u.zone, dt); if (Math.random() < dt * 6) c.smoke.emit({ x: u.x + 2, y: 8, z: u.z, vx: (Math.random() - 0.5) * 3, vy: 3, vz: (Math.random() - 0.5) * 3, life: 0.6, s0: 0.6, s1: 1.6, r: 1, g: 0.9, b: 0.4, a: 0.9, drag: 0.2, buoy: 0 });
      } else if (u.kind === "bus") {
        if (u.stage === 0) { u.stage = 1; u.work = 0; }
        else if (u.stage === 1) { u.work += dt; if (u.work > 8) { const st = c.sys.structures?.stadium, cl = this.ctx.city, near = (ls: { pos: number }[], v: number) => ls.reduce((b, l) => (Math.abs(l.pos - v) < Math.abs(b.pos - v) ? l : b), ls[0]), xs = near(cl.xs, st.x).pos, zs = near(cl.zs, st.z).pos; u.load = 40 + Math.floor(Math.random() * 25); u.wp = [[u.x, u.z], [u.x, zs], [xs, zs], [st.x, zs]]; u.i = 1; u.stage = 2; u.speed = 22; u.work = 0; } }
        else if (u.stage === 2) { u.stage = 3; u.work = 0; }
        else { u.work += dt; if (u.work > 5) { const n = u.load ?? 50; this.sheltered += n; c.stats.evacuated += n; this.units.splice(k, 1); } }
      } else if (u.kind === "police") {
        if (u.ret) { this.units.splice(k, 1); continue; }
        u.park = (u.park ?? 0) + dt; if (u.park > 30 && c.stats.burning + c.stats.collapsed >= 0) { u.ret = true; u.wp = [...u.wp].reverse(); u.i = 1; u.speed = 26; u.park = 0; }
      } else {
        const b = c.city.buildings[u.target];
        if (u.kind === "truck") {
          if (!c.fires.fires.has(u.target) && u.work === 0) { this.release(u); this.units.splice(k, 1); continue; }
          u.work += dt;
          for (let n = 0; n < 2; n++) c.smoke.emit({ x: u.x + (Math.random() - 0.5) * 2, y: 4, z: u.z + (Math.random() - 0.5) * 2, vx: (b.x - u.x) * 0.5 + (Math.random() - 0.5) * 4, vy: 18 + Math.random() * 6, vz: (b.z - u.z) * 0.5 + (Math.random() - 0.5) * 4, life: 1.4, s0: 3, s1: 14, r: 0.8, g: 0.9, b: 1, a: 0.5, drag: 0.15, buoy: 0 });
          const pr = c.sys.grid?.pressureAt(u.x, u.z) ?? 1; this.lowPressure = pr < 0.8 || this.lowPressure;
          if (u.work > 5 / pr) { let ppl = 0; for (const id of c.fires.near(b.x, b.z, 38)) if (c.fires.extinguish(id)) ppl += c.city.buildings[id].pop * 0.5; if (u.base) c.sys.defend?.credit("crew", Math.round(ppl)); this.release(u); u.work = 0; this.retarget(u); }
        } else {
          u.work += dt;
          if (u.work > 6) { this.rescued.add(u.target); { const n = Math.max(2, Math.round(b.pop * 0.25)); c.stats.rescued += n; this.admitted += n; if (u.base) c.sys.defend?.credit("crew", n * 6); } this.release(u); u.work = 0; this.retarget(u); }
        }
      }
    }
    this.draw();
  }

  private spawnCop(tx: number, tz: number) {
    const c = this.ctx.city, near = (ls: { pos: number }[], v: number) => ls.reduce((b, l) => (Math.abs(l.pos - v) < Math.abs(b.pos - v) ? l : b), ls[0]), st = this.ctx.sys.civic.nearest("police", tx, tz) as { door: { x: number; z: number } };
    const d = st.door, zr0 = near(c.zs, d.z).pos, x1 = near(c.xs, tx).pos, z1 = near(c.zs, tz).pos;
    const wp: [number, number][] = [[d.x, d.z], [d.x, zr0], [x1, zr0], [x1, z1]]; this.units.push({ kind: "police", wp, i: 1, x: d.x, z: d.z, yaw: 0, speed: 30, target: -1, work: 0, idle: 0, slot: this.units.length });
  }
  private spawnSvc(kind: "repair" | "bus", d: { x: number; z: number }, tx: number, tz: number, zone?: any) {
    const c = this.ctx.city, near = (ls: { pos: number }[], v: number) => ls.reduce((b, l) => (Math.abs(l.pos - v) < Math.abs(b.pos - v) ? l : b), ls[0]);
    const zr0 = near(c.zs, d.z).pos, x1 = near(c.xs, tx).pos, z1 = near(c.zs, tz).pos, wp: [number, number][] = [[d.x, d.z], [d.x, zr0], [x1, zr0], [x1, z1]];
    this.units.push({ kind, wp, i: 1, x: d.x, z: d.z, yaw: 0, speed: kind === "bus" ? 24 : 28, target: -1, work: 0, idle: 0, slot: this.units.length, zone, stage: 0, px: x1, pz: z1 });
  }
  /** incident commander: send the nearest suitable unit to whatever needs help closest to the click */
  dispatch(x: number, z: number): string {
    const c = this.ctx, fid = this.pickFire(x, z), cid = this.pickCollapsed(x, z), df = fid >= 0 ? Math.hypot(c.city.buildings[fid].x - x, c.city.buildings[fid].z - z) : 1e9, dc = cid >= 0 ? Math.hypot(c.city.buildings[cid].x - x, c.city.buildings[cid].z - z) : 1e9;
    if (Math.min(df, dc) > 260) return "Nothing needs help near that point";
    if (df <= dc) { const b = c.city.buildings[fid]; this.spawn("truck", fid, b.x, b.z); return "Fire engine dispatched"; }
    const b = c.city.buildings[cid]; this.spawn("ambulance", cid, b.x, b.z); return "Ambulance dispatched";
  }
  get hospitalCapacity() { const cv = this.ctx.sys.civic; return 260 * (cv ? cv.stations.filter((s: { kind: string }) => s.kind === "hospital").length : 1); }
  private release(u: Unit) { if (u.target >= 0) this.busy.delete(u.target); }
  private retarget(u: Unit) {
    const id = u.kind === "truck" ? this.pickFire(u.x, u.z) : this.pickCollapsed(u.x, u.z);
    if (id < 0) { u.target = -1; this.units.splice(this.units.indexOf(u), 1); return; }
    const c = this.ctx.city, b = c.buildings[id], near = (ls: { pos: number }[], v: number) => ls.reduce((bb, l) => (Math.abs(l.pos - v) < Math.abs(bb.pos - v) ? l : bb), ls[0]);
    const zr = near(c.zs, b.z).pos, xr = near(c.xs, b.x).pos; u.target = id; this.busy.add(id);
    u.wp = [[u.x, u.z], [u.x, zr], [xr, zr], [xr, b.z]]; u.i = 1;
  }
  private pickFire(x = 0, z = 0) {
    let best = -1, bd = 1e12; for (const id of this.ctx.fires.fires.keys()) { if (this.busy.has(id)) continue; const b = this.ctx.city.buildings[id], d = (b.x - x) ** 2 + (b.z - z) ** 2; if (d < bd) { bd = d; best = id; } } return best;
  }
  private pickCollapsed(x = 0, z = 0) {
    let best = -1, bd = 1e12; const bs = this.ctx.city.buildings;
    for (let i = 0; i < bs.length; i++) { if (this.busy.has(i) || this.rescued.has(i) || this.ctx.view.state[i].collapse === 0) continue; const b = bs[i], d = (b.x - x) ** 2 + (b.z - z) ** 2 + Math.random() * 4000; if (d < bd) { bd = d; best = i; } }
    return best;
  }

  private draw() {
    let nt = 0, na = 0, np = 0, nr = 0, nu = 0, nb = 0; const flash = Math.floor(this.t * 6) % 2;
    for (const u of this.units) {
      const y = Math.max(0.2, groundY(u.x, u.z)); this.p.set(u.x, y, u.z); this.q.setFromAxisAngle(this.up, u.yaw); this.m.compose(this.p, this.q, this.s);
      const mesh = u.kind === "truck" ? this.trucks : u.kind === "ambulance" ? this.ambs : u.kind === "police" ? this.cops : u.kind === "repair" ? this.reps : this.buses; const idx = u.kind === "truck" ? nt++ : u.kind === "ambulance" ? na++ : u.kind === "police" ? np++ : u.kind === "repair" ? nr++ : nu++; mesh.setMatrixAt(idx, this.m);
      if (u.kind === "bus") continue;
      for (const side of [-1, 1]) {
        const lp = new THREE.Vector3(u.kind === "truck" ? 3 : u.kind === "police" ? 0.2 : u.kind === "repair" ? 3 : 2.5, u.kind === "truck" ? 3.8 : u.kind === "police" ? 2.35 : u.kind === "repair" ? 3.3 : 3.0, side * 0.6).applyQuaternion(this.q).add(this.p); this.m.compose(lp, this.q, this.s); this.bars.setMatrixAt(nb, this.m);
        this.bars.setColorAt(nb, this.col.set(u.kind === "repair" ? ((flash ^ (side > 0 ? 1 : 0)) ? 0xffa020 : 0x553300) : (flash ^ (side > 0 ? 1 : 0)) ? 0xff2a1a : 0x2a5cff).multiplyScalar(3)); nb++;
      }
    }
    this.trucks.count = nt; this.ambs.count = na; this.cops.count = np; this.reps.count = nr; this.buses.count = nu; this.bars.count = nb;
    for (const m of [this.trucks, this.ambs, this.cops, this.reps, this.buses, this.bars]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  reset() { this.units = []; this.busy.clear(); this.rescued.clear(); this.armT = 0; this.waveT = 0; this.copT = 0; this.svcT = 0; this.sheltered = 0; this.admitted = 0; this.lowPressure = false; this.draw(); }
}
