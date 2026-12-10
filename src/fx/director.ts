import * as THREE from "three";
import type { Ctx } from "../core";
import type { CameraRig } from "../camera";
import { groundY } from "../world/terrain";

type Shot = "wide" | "mid" | "street" | "heli" | "fire" | "tour";

/**
 * Director camera: while the camera is in "cinematic" mode it cuts between wide, mid, street-level,
 * helicopter and burning-building shots, always choosing something that is actually happening.
 */
export class Director {
  private timer = 0; private hold = 0; private last: Shot = "wide"; private n = 0; private tourI = 0;
  label = "";
  constructor(private ctx: Ctx, private rig: CameraRig, private heli: () => { x: number; y: number; z: number }[], private pois: () => { x: number; z: number }[]) {
    rig.onFly = () => { this.hold = 9; };
  }

  private hot(): { x: number; z: number } | null {
    const c = this.ctx, tor = c.calamities.get("tornado") as unknown as { running: boolean; pos: { x: number; z: number } } | undefined;
    if (tor?.running) return { x: tor.pos.x, z: tor.pos.z };
    const vo = c.sys.structures?.volcano; if (vo?.erupting) return { x: vo.x, z: vo.z + 700 };
    const ids = [...c.fires.fires.keys()];
    if (ids.length && Math.random() < 0.7) { const b = c.city.buildings[ids[Math.floor(Math.random() * ids.length)]]; return { x: b.x, z: b.z }; }
    if (c.epicenter && [...c.calamities.values()].some((k) => k.running)) return { x: c.epicenter.x, z: c.epicenter.z };
    if (c.flood.active) return { x: 100 + (Math.random() - 0.5) * 600, z: 420 };
    return null;
  }

  private cut() {
    const c = this.ctx, rig = this.rig, hot = this.hot(); this.n++;
    rig.chase = null; rig.autoSpin = (Math.random() < 0.5 ? -1 : 1) * (0.035 + Math.random() * 0.05);
    const V = (x: number, z: number, dy = 0) => new THREE.Vector3(x, Math.max(0, groundY(Math.max(-1300, Math.min(1300, x)), Math.max(-1300, Math.min(1300, z)))) + dy, z);
    const yaw = Math.random() * 360;
    if (!hot) {
      // calm: tour the city and its landmarks
      const p = this.pois(), a = p[this.tourI++ % p.length]; this.last = "tour"; this.label = "Tour";
      rig.flyTo(V(a.x, a.z), 380 + Math.random() * 520, yaw, 16 + Math.random() * 14, 4.2, true); this.timer = 10 + Math.random() * 3; return;
    }
    const picks: Shot[] = ["wide", "mid", "street", "fire", "heli", "mid", "street"].filter((k) => k !== this.last && (k !== "heli" || this.heli().length > 0)) as Shot[];
    const s = picks[Math.floor(Math.random() * picks.length)] ?? "wide"; this.last = s; this.label = s;
    switch (s) {
      case "wide": rig.flyTo(V(hot.x, hot.z), 1350, yaw, 26, 3.2, true); this.timer = 7; break;
      case "mid": rig.flyTo(V(hot.x, hot.z), 520, yaw, 22, 2.8, true); this.timer = 7; break;
      case "fire": rig.flyTo(V(hot.x, hot.z, 25), 230, yaw, 15, 2.6, true); this.timer = 6.5; break;
      case "street": { const ang = Math.random() * 6.28, d = 60 + Math.random() * 120; rig.flyTo(V(hot.x + Math.cos(ang) * d, hot.z + Math.sin(ang) * d, 6), 70 + Math.random() * 60, ((ang * 180) / Math.PI + 180) % 360, 5, 2.4, true); this.timer = 6; break; }
      case "heli": { rig.startChase(() => { const h = this.heli()[0]; return h ? new THREE.Vector3(h.x, h.y, h.z) : null; }); this.timer = 8; break; }
    }
    void c;
  }

  update(dt: number) {
    if (this.rig.mode !== "cinematic") { this.timer = 0; return; }
    if (this.hold > 0) { this.hold -= dt; return; }
    this.timer -= dt; if (this.timer <= 0) this.cut();
  }
}
