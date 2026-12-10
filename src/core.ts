import type * as THREE from "three";
import type { CameraRig } from "./camera";
import type { CityData } from "./world/cityGen";
import type { Environment } from "./render/environment";
import type { CityView } from "./render/cityView";
import type { FloodSim } from "./sim/floodSim";
import type { SpritePool, Debris, Rain, Lightning } from "./fx/particles";
import type { FireSystem } from "./fx/fires";
import type { DestructionSystem } from "./fx/destruction";
import type { Traffic } from "./traffic";
import type { AudioEngine } from "./audio";
import type { Calamity } from "./calamities/base";

export interface Stats { collapsed: number; damaged: number; burning: number; floodedKm2: number; maxDepth: number; exposed: number; magnitude: number; peakGround: number; saved: number; casualties: number; evacuated: number; rescued: number }

/** Everything a calamity can touch. Built once in main.ts and passed to every plugin. */
export interface Ctx {
  scene: THREE.Scene; camera: THREE.PerspectiveCamera; rig: CameraRig; env: Environment; city: CityData; view: CityView;
  flood: FloodSim; smoke: SpritePool; fire: SpritePool; debris: Debris; rain: Rain; lightning: Lightning; fires: FireSystem; destruction: DestructionSystem; traffic: Traffic; audio: AudioEngine;
  crack: { canvas: HTMLCanvasElement; tex: THREE.Texture };
  stats: Stats;
  epicenter: { x: number; z: number } | null;
  log: (msg: string, level?: "info" | "warn" | "alert") => void;
  banner: (msg: string, ms?: number) => void;
  calamities: Map<string, Calamity>;
  buildingsNear: (x: number, z: number, r: number) => number[];
  alertLevel: number;
  /** requested simulation speed multiplier (1 = normal, <1 = slow motion); calamities set it, main eases toward it */
  slowmo: number;
  /** late-bound systems (structures, defend, grid, soundscape...) so plugins can reach each other without import cycles */
  sys: Record<string, any>;
}
