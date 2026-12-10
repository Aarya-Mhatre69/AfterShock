import type { Ctx } from "../core";

export interface ParamDef { key: string; label: string; min: number; max: number; step: number; value: number; unit?: string; format?: (v: number) => string }
export interface OptionDef { key: string; label: string; value: string; options: { value: string; label: string }[] }
export interface ToggleDef { key: string; label: string; value: boolean }

/**
 * Plugin contract. To add a new calamity: extend this class, declare its params/options/toggles,
 * implement start/update/stop, and register it in calamities/index.ts. The UI is generated from the declarations.
 */
export abstract class Calamity {
  abstract readonly id: string;
  abstract readonly name: string;
  abstract readonly blurb: string;
  abstract readonly icon: string;                 // short emoji-free glyph label for the card
  abstract readonly category: "natural" | "manmade";
  params: ParamDef[] = []; options: OptionDef[] = []; toggles: ToggleDef[] = [];
  needsEpicenter = false; hue?: number;
  running = false; elapsed = 0;
  /** where people should flee from while this calamity runs (optional) */
  hazard: { x: number; z: number; r: number } | null = null;
  constructor(protected ctx: Ctx) {}

  p(key: string) { return this.params.find((x) => x.key === key)!.value; }
  o(key: string) { return this.options.find((x) => x.key === key)!.value; }
  tog(key: string) { return this.toggles.find((x) => x.key === key)!.value; }

  /** begin the event */
  abstract start(): void;
  /** per-frame update while running (dt = real seconds) */
  abstract update(dt: number): void;
  /** abort / clean up (called on reset or before restart) */
  abstract stop(): void;
  /** full reset of any persistent visual state (cracks, etc.) */
  reset(): void { this.stop(); }
  /** one-line live status for the HUD */
  status(): string { return this.running ? "active" : "idle"; }
  /** called once after the plugin is created and the world exists */
  init(): void {}
}
