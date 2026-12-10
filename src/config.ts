// Global world constants. +x = east, +z = south (towards the sea), +y = up. Units are metres.
export const WORLD = 2400;
export const HALF = WORLD / 2;
export const SIM_N = 200;               // flood-sim grid resolution
export const CELL = WORLD / SIM_N;      // 12 m
export const SEED = 20261209;
export const NEAR_SPAN = 2640;          // detailed terrain mesh span
export const NEAR_MIN = -NEAR_SPAN / 2;
export const CITY_NAME = "Kestrel Bay";

/** footprints kept clear of generated buildings and trees (big landmarks sit here) */
export const RESERVE: { x: number; z: number; hw: number; hd: number }[] = [{ x: -136, z: 115, hw: 46, hd: 50 }, { x: -808, z: 315, hw: 50, hd: 50 },
  // civic services spread over the city (see render/civic.ts), plus the airport and metro depot
  { x: 126, z: 113, hw: 40, hd: 44 }, { x: 216, z: 113, hw: 40, hd: 44 },
  { x: -330, z: 215, hw: 40, hd: 40 }, { x: 613, z: 315, hw: 40, hd: 40 }, { x: 302, z: -388, hw: 40, hd: 40 },
  { x: -136, z: -94, hw: 40, hd: 40 }, { x: 613, z: 415, hw: 40, hd: 40 }, { x: 785, z: 113, hw: 40, hd: 40 },
  { x: 302, z: -283, hw: 40, hd: 44 }, { x: -330, z: 10, hw: 40, hd: 44 }, { x: 880, z: 215, hw: 40, hd: 44 },
  { x: -800, z: -440, hw: 275, hd: 85 },
  // landmarks (render/extras.ts)
  { x: -136, z: 315, hw: 40, hd: 42 }, { x: -334, z: 315, hw: 40, hd: 42 }, { x: -334, z: 116, hw: 40, hd: 42 },
  // outer-district developments (render/districts.ts)
  { x: 880, z: 315, hw: 44, hd: 46 }, { x: 127, z: -94, hw: 42, hd: 46 }, { x: 508, z: 10, hw: 46, hd: 42 }, { x: -230, z: -283, hw: 40, hd: 50 }, { x: 398, z: -388, hw: 42, hd: 40 }, { x: 613, z: 215, hw: 36, hd: 40 },
  { x: -428, z: -283, hw: 38, hd: 50 }, { x: 1061, z: 113, hw: 46, hd: 46 }, { x: -906, z: 113, hw: 40, hd: 46 }, { x: -230, z: 10, hw: 40, hd: 40 }, { x: 880, z: -94, hw: 44, hd: 46 }
];
export const reserved = (x: number, z: number, pad = 0) => RESERVE.some((r) => Math.abs(x - r.x) < r.hw + pad && Math.abs(z - r.z) < r.hd + pad);
