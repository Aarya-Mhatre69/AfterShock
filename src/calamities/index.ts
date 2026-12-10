import type { Ctx } from "../core";
import type { Calamity } from "./base";
import { Earthquake } from "./earthquake";
import { Flood } from "./flood";
import { Explosion } from "./manmade";
import { Atomic } from "./atomic";
import { Tornado } from "./tornado";
import { Meteor } from "./meteor";
import { Cyclone } from "./weather";
import { PlaneCrash, TowerCollapse } from "./incidents";
import { MissileStrike, Bioweapon, OrbitalStrike } from "./warfare";
import { Wildfire, VolcanoEruption, BridgeFailure, Cyberattack } from "./extra";

/**
 * Registry. Add a new calamity by writing a class that extends Calamity and listing it here.
 * Everything else (UI cards, sliders, toggles, status line, reset) is generated from its declarations.
 */
export const REGISTRY: ((ctx: Ctx) => Calamity)[] = [
  // natural: the nine that fit keys 1-9
  (c) => new Earthquake(c),
  (c) => new Flood(c),            // storm surge, tsunami, dam burst
  (c) => new Tornado(c),
  (c) => new Meteor(c),
  (c) => new Cyclone(c),
  (c) => new Wildfire(c),
  (c) => new VolcanoEruption(c),
  // man-made: the nine that fit keys 1-9
  (c) => new Atomic(c),
  (c) => new MissileStrike(c),
  (c) => new Bioweapon(c),
  (c) => new OrbitalStrike(c),
  (c) => new Explosion(c),
  (c) => new PlaneCrash(c),
  (c) => new TowerCollapse(c),
  (c) => new BridgeFailure(c),
  (c) => new Cyberattack(c),
];

export function createCalamities(ctx: Ctx) {
  const m = new Map<string, Calamity>();
  for (const f of REGISTRY) { const c = f(ctx); m.set(c.id, c); }
  ctx.calamities = m; m.forEach((c) => c.init());
  return m;
}
