<div align="center">

# 🌆 AFTERSHOCK

**Build a city. Break it. Save it.**
A procedural 3D coastal city where you unleash 18 disasters, then fight to protect it, all in your browser.

[![Play now](https://img.shields.io/badge/▶_PLAY_NOW-live_demo-ff4d3d?style=for-the-badge)](https://aftershock-sooty.vercel.app)
[![Stars](https://img.shields.io/github/stars/Aarya-Mhatre69/AfterShock?style=for-the-badge&color=ffb703)](https://github.com/Aarya-Mhatre69/AfterShock/stargazers)
[![License](https://img.shields.io/badge/license-MIT-4cc38a?style=for-the-badge)](LICENSE)
[![Three.js](https://img.shields.io/badge/three.js-r170-black?style=for-the-badge&logo=threedotjs)](https://threejs.org)

<img src="docs/media/demo.gif" alt="AFTERSHOCK gameplay" width="860">

</div>

## ✨ What you get

| 🏙️ A living city | 💥 18 calamities | 🛟 Defend it |
|---|---|---|
| ~180k people, traffic, metro, ships, boats, day/night | Natural and man-made, each with its own physics | Fire, police and hospitals, dispatch, scored missions |

<p align="center">
  <img src="docs/media/river.jpg" width="49%" alt="River and bridges">
  <img src="docs/media/missile.jpg" width="49%" alt="Missile strike">
</p>

## 💣 The calamities

| 🌍 Natural | ☢️ Man-made |
|---|---|
| Earthquake · Storm Surge · Tsunami | Atomic Bomb · Missile Strike · Orbital Strike |
| Dam Burst · Tornado · Meteor Strike | Bioweapon · Industrial Blast · Cyberattack |
| Cyclone · Wildfire · Volcano | Plane Crash · Tower Collapse · Bridge Collapse |

Press **1-9** to pick one, **Tab** to switch category, click the map to strike.

## 🚀 Run it

```bash
git clone https://github.com/Aarya-Mhatre69/AfterShock.git
cd AfterShock && npm install && npm run dev
```

Open http://localhost:5190. Built with TypeScript, Vite and three.js. No assets, everything is generated.

## 🧩 Add your own calamity in minutes

Every disaster is a tiny plugin. Extend `Calamity`, add it to the list, and the card, sliders and HUD appear on their own.

```ts
export class SolarFlare extends Calamity {
  readonly id = "flare"; readonly name = "Solar Flare"; readonly category = "natural" as const;
  start() { /* spark it */ }  update(dt: number) { /* run it */ }  stop() { /* clean up */ }
}
```

👉 See [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues are labelled, and PRs with a GIF get merged fastest.

## 🗺️ Roadmap

- [x] 18 calamities, civic services, metro, river life
- [ ] Replay timeline (scrub back through a disaster)
- [ ] Freight rail and road bridges
- [ ] More cities and biomes
- [ ] Mobile controls

<div align="center">

If AFTERSHOCK made you say "whoa", a ⭐ helps others find it.

</div>
