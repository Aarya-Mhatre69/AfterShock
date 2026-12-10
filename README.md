# AFTERSHOCK — Kestrel Bay Calamity Simulator

A procedural, realistic-looking 3D coastal city (~2,800 buildings, river, harbour bay, hills) built with
three.js + TypeScript + Vite, where you can unleash disasters and watch the city react.

## Run

```
npm install
npm run dev      # http://localhost:5190
npm run build    # production bundle in dist/
```

## Using it

The dock at the bottom has three tabs (Tab key cycles them, keys 1-9 pick a button):

- **Natural**: Earthquake, Storm Surge, Tsunami, Dam Burst, Tornado, Meteor Strike, Wildfire, Landslide, Eruption
- **Man-made**: Firestorm, Industrial Blast, Atomic Bomb, Chemical Leak, Bridge Collapse, Cyberattack, Chaos Mode
- **Defend**: spend a 100-point budget *before* a disaster on Sandbags (15), Firebreak (20), Siren (10), Crew base (25)

Press a calamity, then click the map to place it (floods, eruption and bridge launch immediately). Esc cancels.
A guided tour plays on first visit; press `?` to replay it. Press `M` for sound.

The **View** panel (top right, key `V`) holds every camera: **Orbit**, **Director** (auto-cuts), **Drone** (F; WASD, Space/Q up and down, Shift boost, Z slow, wheel speed, inertia, roofs block it), **Walk** (G; WASD, Shift run, Space jump, V crouch, collision), **Follow** cams (helicopter on H, press again for the next one; fire truck, ambulance, police car) and **Go to** (Command Center, stations, hospital, City Hall, stadium, power plant, airport; shift-click a civic building to walk there).

## Calamities (all in `src/calamities/`)

| Type | Calamity | Notes |
|------|----------|-------|
| Natural | Earthquake | M5-9.5, per-building oscillators, collapses, cracks, fires, aftershocks, optional tsunami |
| Natural | Flood | storm surge, tsunami, dam burst: shallow-water solver with urban porosity |
| Natural | Tornado | rotating funnel tracks through the city, flinging debris and toppling buildings |
| Natural | Meteor Strike | impactor plus fragments, shock front, ring destruction |
| Natural | Wildfire | wind-driven front through the hill forests and suburbs |
| Natural | Landslide | debris flow follows the steepest descent and takes buildings with it |
| Natural | Eruption | Mount Kestrel: ash column, lava bombs on the northern districts, pyroclastic flow, ashfall |
| Man-made | Firestorm | wind-driven fire spread |
| Man-made | Industrial Blast | shockwave, debris, fires |
| Man-made | Atomic Bomb | airburst: flash, fireball, dome shockwave, mushroom cloud, ring destruction |
| Man-made | Chemical Leak | toxic cloud drifting downwind, casualties inside it |
| Man-made | Bridge Collapse | the suspension bridge sways in resonance until the deck tears away |
| Man-made | Cyberattack | cascading blackout from a substation, power station trips, traffic freezes |

## Systems that make it feel alive

- **Landmarks** (`src/render/landmarks.ts`): lighthouse, radio tower, harbour cranes, containers, ships, upriver dam. They topple, drown or run aground.
- **Structures** (`src/render/structures.ts`): stadium (floodlights fall, roof collapses), power station with steaming cooling towers (trips and blacks out the grid), suspension bridge (sways in storms, quakes and tornadoes, snaps), airport with planes taking off and landing, and the volcano.
- **Civic services** (`render/civic.ts`): the Disaster Management Center (roof helipad, radar) and City Hall sit downtown; three fire stations, three police stations and three hospitals (two with rooftop helipads) are spread across the city. Helicopters lift off from the nearest pad, and fire trucks, ambulances and police cars roll out of the station closest to the incident. The mayor declares a state of emergency; the flag drops to half-mast. Police seal the hazard perimeter.
- **Districts** (`render/districts.ts`): Kestrel Fair (Ferris wheel, carousel, roller coaster), two construction sites where towers rise floor by floor under rotating cranes, three schools, three parks with ponds and parking lots (one multi-storey).
- **Phase 1 services** (`fx/responders.ts`, `fx/grid.ts`): orange repair crews drive to blackout zones and restore power faster; evacuation buses collect people near the hazard and take them to the stadium shelter; fire trucks slow down where the grid (water pumps) is down; City Hall sends PA broadcasts that reflect what is happening. See `PLAN.md` for the roadmap.
- **Phases 2-4** (see `PLAN.md`): Cyclone, Heatwave and Blizzard calamities (`calamities/weather.ts`); Defend tab can place fire, police and hospital stations that join dispatch, a Dispatch tool and graded Missions (`fx/missions.ts`); cathedral, university, stock exchange, cargo port and footbridges (`render/extras.ts`); live City panel (population, power, water, hospitals) and panned sirens.
- **Layout**: dense core blocks, wide suburban superblocks and median boulevards, built on the street skeleton in `world/cityGen.ts`.
- **Metro** (`render/metro.ts`): elevated line along the z=262 avenue with eight stations (Westgate to Airport) and two shuttle trains that halt during blackouts and quakes.
- **Waterfront** (`render/waterfront.ts`): seawall promenade with lamps and palms, piers (one with a Ferris wheel), a marina and bobbing boats.
- **Airport** now sits on the city's east edge (scaled regional airfield).
- **Rescue crews** arrive on their own about 6 s into any disaster: helicopters (`fx/rescue.ts`) douse fires, fire trucks and ambulances (`fx/responders.ts`) drive the street grid, fight fires and pull people from rubble.
- **Crowd** (`fx/crowd.ts`): 760 pedestrians who flee along the roads and can be caught by collapses, fire, floodwater, blasts, the tornado or toxic gas.
- **Secondary effects** (`fx/secondary.ts`, `fx/grid.ts`): gas-main explosions in big fires, aftershocks that finish off weakened buildings, blackouts from heavy damage, metro stations that flood.
- **Defend mode** (`fx/defend.ts`): sandbag walls raise the flood-sim bed, firebreaks keep fire from taking hold, sirens warn crowds early, crew bases launch trucks and ambulances sooner. The aftermath report shows an estimate of the people each defence protected.
- **Sound design** (`audio.ts`, `fx/soundscape.ts`): all procedural. Rotors, sirens, fire crackle, crowd screams, two-way radio chatter, wind, city hum, and a muffling filter in slow motion.
- **Director camera** (`fx/director.ts`), **tour** (`tour.ts`), **minimap**, **aftermath report**, auto quality tiers.

Debug: `window.__dbg`, `window.__speed` (time multiplier).

## Adding a calamity

1. Create `src/calamities/mything.ts` extending `Calamity` (`base.ts`). Declare `params`, `options`, `toggles`
   — the HUD card and controls are generated automatically.
2. Implement `start(ctx)`, `update(dt, ctx)`, `stop()`, `reset()`, `status()`. `ctx` (see `src/core.ts`) exposes
   the city view, fires, debris, destruction, flood, environment, camera shake, audio and event log.
3. Register it in `REGISTRY` in `src/calamities/index.ts`. Set `category` ("natural" or "manmade") to choose its dock tab and `hue` for the button colour. Set `hazard` while it runs so the crowd flees.

## Layout

- `src/world/` terrain function and procedural city generator
- `src/render/` materials (injected window/damage/flood shaders), environment, instanced city view
- `src/sim/floodSim.ts` flood solver; `src/fx/` particles, fires, destruction
- `src/ui.ts`, `src/camera.ts`, `src/tour.ts`, `src/traffic.ts`, `src/audio.ts`, `src/main.ts`

Debug handle: `window.__dbg` in the browser console.

## Credits

Built using the reference Mumbai 3D viewer as a study of structure and techniques (analysed manually); all
geometry, shaders and simulation code here are original.
