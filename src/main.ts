import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import "./style.css";
import { buildFarGeometry, buildNearGeometry, groundY, initTerrain } from "./world/terrain";
import { generateCity } from "./world/cityGen";
import { Environment } from "./render/environment";
import { createGroundMaterial } from "./render/materials";
import { CityView } from "./render/cityView";
import { bakeGround } from "./render/groundBake";
import { U } from "./render/shared";
import { CameraRig } from "./camera";
import { FloodSim } from "./sim/floodSim";
import { Debris, Lightning, Rain, SpritePool } from "./fx/particles";
import { FireSystem } from "./fx/fires";
import { DestructionSystem } from "./fx/destruction";
import { Traffic } from "./traffic";
import { AudioEngine } from "./audio";
import { createCalamities } from "./calamities";
import { Ui } from "./ui";
import { Landmarks } from "./render/landmarks";
import { Rescue } from "./fx/rescue";
import { Responders } from "./fx/responders";
import { Crowd } from "./fx/crowd";
import { Structures } from "./render/structures";
import { Civic } from "./render/civic";
import { Metro } from "./render/metro";
import { Districts } from "./render/districts";
import { Waterfront } from "./render/waterfront";
import { Director } from "./fx/director";
import { Soundscape } from "./fx/soundscape";
import { Grid } from "./fx/grid";
import { Secondary } from "./fx/secondary";
import { Defend } from "./fx/defend";
import { Missions } from "./fx/missions";
import { Extras } from "./render/extras";
import { River } from "./render/river";
import { RiverLife } from "./render/riverlife";
import { Tour } from "./tour";
import type { Ctx } from "./core";
import { clamp } from "./util";

const $ = (id: string) => document.getElementById(id)!;
const tick = () => new Promise<void>((r) => setTimeout(r, 16));
const QUALITY: Record<string, { pr: number; shadow: number; bloom: boolean; msaa: number }> = {
  Low: { pr: 1, shadow: 2048, bloom: false, msaa: 0 }, Medium: { pr: 1, shadow: 2048, bloom: true, msaa: 0 },
  High: { pr: 1.5, shadow: 4096, bloom: true, msaa: 4 }, Ultra: { pr: 2, shadow: 4096, bloom: true, msaa: 4 },
};

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uShake: { value: 0 }, uAlert: { value: 0 }, uStorm: { value: 0 }, uDrama: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) } },
  vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uShake, uAlert, uStorm, uDrama; uniform vec2 uRes; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r = dot(c, c);
      vec2 off = c * (0.0025 + uShake * 0.01) * r * 4.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      // subtle ink outline from luminance edges (stylised accent on a realistic image)
      vec2 px = 1.0 / uRes; float L = dot(col, vec3(0.3, 0.59, 0.11));
      float l1 = dot(texture2D(tDiffuse, vUv + vec2(px.x, 0.0)).rgb, vec3(0.3, 0.59, 0.11)), l2 = dot(texture2D(tDiffuse, vUv + vec2(0.0, px.y)).rgb, vec3(0.3, 0.59, 0.11));
      float edge = smoothstep(0.15, 0.5, abs(L - l1) + abs(L - l2)); col *= 1.0 - edge * 0.3;
      col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 1.4);
      // calamity drama: violet sky glow above, ember glow at the horizon
      float up = smoothstep(0.35, 1.0, vUv.y), lo = smoothstep(0.6, 0.0, abs(vUv.y - 0.55));
      col = col * mix(vec3(1.0), vec3(1.04, 0.92, 0.98), uDrama) + uDrama * (vec3(0.30, 0.07, 0.38) * up * 0.2 + vec3(0.55, 0.2, 0.05) * lo * 0.14);
      col *= 1.0 - smoothstep(0.1, 0.62, r) * (0.42 + 0.2 * uStorm);
      col = mix(col, vec3(dot(col, vec3(0.3, 0.59, 0.11))), uStorm * 0.25);
      col += (h(vUv * 931.0 + uTime) - 0.5) * 0.018;
      col *= vec3(1.0 + uAlert * 0.05, 1.0, 1.0 - uAlert * 0.03);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

async function main() {
  const loadText = $("loadText"), loadBar = $("loadBar") as HTMLElement;
  const step = async (msg: string, p: number) => { loadText.textContent = msg; loadBar.style.width = `${p * 100}%`; await tick(); };
  try {
    const canvas = $("gl") as HTMLCanvasElement;
    if (!document.createElement("canvas").getContext("webgl2")) throw new Error("WebGL 2 is required. Enable hardware acceleration or try another browser.");
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(50, 1, 3, 80000);

    await step("Shaping terrain and coastline", 0.1);
    const hg = initTerrain();
    const near = new THREE.Mesh(buildNearGeometry(hg), createGroundMaterial(false)); near.receiveShadow = true; near.frustumCulled = false;
    const far = new THREE.Mesh(buildFarGeometry(), createGroundMaterial(true)); far.frustumCulled = false;
    scene.add(near, far);

    await step("Laying out streets and districts", 0.35);
    const city = generateCity();
    const crack = bakeGround(city);
    await step(`Raising ${city.buildings.length} buildings`, 0.55);
    const env = new Environment(scene, renderer);
    const view = new CityView(city); scene.add(view.group);
    await step("Filling the harbour and river", 0.7);
    const flood = new FloodSim(city); scene.add(flood.group); flood.updateGpu(0);
    const traffic = new Traffic(city, flood); scene.add(traffic.group);

    // effects
    const smoke = new SpritePool(9000, false), fireP = new SpritePool(6000, true), debris = new Debris(3000), rain = new Rain(), lightning = new Lightning();
    scene.add(smoke.points, fireP.points, debris.mesh, rain.lines, lightning.group);

    // post
    const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 }));
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.4, 0.7, 1.5); composer.addPass(bloom);
    const grade = new ShaderPass(GRADE); composer.addPass(grade);
    composer.addPass(new OutputPass());
    let qName = "High"; try { qName = localStorage.getItem("aftershock-q") ?? "High"; } catch { /* ignore */ }
    if (!QUALITY[qName]) qName = "High";
    const applyQuality = (name: string) => {
      qName = name; const Q = QUALITY[name]; try { localStorage.setItem("aftershock-q", name); } catch { /* private mode */ }
      renderer.setPixelRatio(Math.min(devicePixelRatio, Q.pr)); renderer.setSize(innerWidth, innerHeight, false); composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight);
      for (const rt of [composer.renderTarget1, composer.renderTarget2]) { rt.samples = Q.msaa; rt.dispose(); }
      bloom.enabled = Q.bloom; env.setShadowSize(Q.shadow); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
    };
    addEventListener("resize", () => applyQuality(qName));

    const clampW = (v: number) => clamp(v, -1300, 1300);
    const rig = new CameraRig(camera, canvas, (x, z) => Math.max(groundY(clampW(x), clampW(z)), 0));
    const home = () => rig.flyTo(new THREE.Vector3(120, 5, 250), 950, 200, 26, 2.2);
    rig.set(new THREE.Vector3(120, 5, 250), 1050, 205, 24, true);

    // ---- shared context ----
    const stats = { collapsed: 0, damaged: 0, burning: 0, floodedKm2: 0, maxDepth: 0, exposed: 0, magnitude: 0, peakGround: 0, saved: 0, casualties: 0, evacuated: 0, rescued: 0 };
    const ctx = { scene, camera, rig, env, city, view, flood, smoke, fire: fireP, debris, rain, lightning, traffic, audio: new AudioEngine(), crack: { canvas: crack.crackCanvas, tex: crack.crackTex }, stats, epicenter: null, alertLevel: 0, slowmo: 1, calamities: new Map(), sys: {}, log: () => {}, banner: () => {}, buildingsNear: () => [] } as unknown as Ctx;
    ctx.fires = new FireSystem(ctx); ctx.destruction = new DestructionSystem(ctx); ctx.buildingsNear = (x, z, r) => ctx.fires.near(x, z, r);
    createCalamities(ctx);
    const landmarks = new Landmarks(ctx), rescue = new Rescue(ctx), responders = new Responders(ctx), crowd = new Crowd(ctx); ctx.sys.responders = responders;
    const grid = new Grid(ctx); ctx.sys.grid = grid;
    const civic = new Civic(ctx); ctx.sys.civic = civic; const districts = new Districts(ctx), metro = new Metro(ctx), waterfront = new Waterfront(ctx); ctx.sys.metro = metro; const extras = new Extras(ctx); new River(ctx); const riverLife = new RiverLife(ctx, city);
    const structures = new Structures(ctx); ctx.sys.structures = structures;
    const secondary = new Secondary(ctx); ctx.sys.secondary = secondary;
    const defend = new Defend(ctx, city.population / crowd.N); ctx.sys.defend = defend;
    const director = new Director(ctx, rig, () => rescue.positions(), () => [...structures.pois(), ...civic.pois()]);
    const soundscape = new Soundscape(ctx, () => rescue.positions(), () => responders.count, () => crowd.fleeing);
    // street-level walking collides with building footprints
    rig.walkSpawn = (x, z) => {
      const nx = city.xs.reduce((b, l) => (Math.abs(l.pos - x) < Math.abs(b.pos - x) ? l : b)), nz = city.zs.reduce((b, l) => (Math.abs(l.pos - z) < Math.abs(b.pos - z) ? l : b));
      const ax = Math.abs(nx.pos - x), az = Math.abs(nz.pos - z); return ax < az ? [nx.pos, z] : [x, nz.pos];
    };
    rig.roofAt = (x, z) => { let top = Math.max(civic.roofAt(x, z), districts.roofAt(x, z), extras.roofAt(x, z)); for (const id of ctx.fires.near(x, z, 40)) { const b = city.buildings[id], st = view.state[id]; if (st.collapse && st.fy < 0.25) continue; if (Math.abs(x - b.x) < b.w / 2 + 1 && Math.abs(z - b.z) < b.d / 2 + 1) top = Math.max(top, b.y0 + b.h); } return top; };
    rig.blocked = (x, z) => { if (civic.blocked(x, z) || districts.blocked(x, z) || extras.blocked(x, z)) return true; for (const id of ctx.fires.near(x, z, 40)) { const b = city.buildings[id], st = view.state[id]; if (st.collapse && st.fy < 0.25) continue; if (Math.abs(x - b.x) < b.w / 2 + 1.1 && Math.abs(z - b.z) < b.d / 2 + 1.1) return true; } return false; };

    // ---- epicenter marker + picking ----
    const marker = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(26, 30, 48).rotateX(-Math.PI / 2), ringMat);
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 500, 12, 1, true).translate(0, 250, 0), new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
    marker.add(ring, beam); marker.visible = false; scene.add(marker);
    let picking = false;
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
    const gAt = (x: number, z: number) => Math.max(0, groundY(clampW(x), clampW(z)));
    const pickGround = (cx: number, cy: number): THREE.Vector3 | null => {
      ndc.set((cx / innerWidth) * 2 - 1, -(cy / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
      const o = ray.ray.origin, d = ray.ray.direction; let tPrev = 0;
      for (let t = 20; t < 9000; t += Math.max(10, t * 0.01)) {
        const hh = o.y + d.y * t - gAt(o.x + d.x * t, o.z + d.z * t);
        if (hh < 0) { let a = tPrev, b = t; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (o.y + d.y * m - gAt(o.x + d.x * m, o.z + d.z * m) < 0) b = m; else a = m; } return new THREE.Vector3(o.x + d.x * b, 0, o.z + d.z * b); }
        tPrev = t;
      }
      return null;
    };
    let downAt = [0, 0];
    canvas.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; });
    canvas.addEventListener("pointermove", (e) => { if (!picking) return; const p = pickGround(e.clientX, e.clientY); if (p && Math.abs(p.x) < 1300 && Math.abs(p.z) < 1500) { marker.visible = true; marker.position.set(p.x, gAt(p.x, p.z), p.z); } });
    canvas.addEventListener("pointerup", (e) => {
      if (!picking || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
      const p = pickGround(e.clientX, e.clientY); if (!p) return;
      ctx.epicenter = { x: p.x, z: p.z }; picking = false; marker.position.set(p.x, gAt(p.x, p.z), p.z); marker.visible = true; ui.epicenterSet();
      ctx.log(`Target set at ${Math.round(p.x)}, ${Math.round(p.z)} m`, "info");
    });
    addEventListener("keydown", (e) => { if (e.key === "Escape" && picking) { picking = false; ui.cancelPick(); } });

    // ---- scenarios ----
    const frame = (x: number, z: number, d: number, yaw: number, pitch: number) => rig.flyTo(new THREE.Vector3(x, gAt(x, z), z), d, yaw, pitch, 3.8);
    // ---- chaos mode: a random calamity every ~10 s ----
    let chaos = false, chaosT = 0;
    const rnd = (a: number, b: number) => a + Math.random() * (b - a);
    const chaosStrike = () => {
      const list = ["earthquake", "surge", "tsunami", "dam", "explosion", "atomic", "tornado", "meteor", "earthquake", "wildfire", "missile", "bio", "orbital", "plane", "tower", "cyber", "volcano", "bridge"]; const pick = list[Math.floor(Math.random() * list.length)];
      const hills = pick === "wildfire"; ctx.epicenter = hills ? { x: rnd(-500, 500), z: rnd(-1000, -600) } : { x: rnd(-450, 650), z: rnd(-80, 480) };
      const cal = ctx.calamities.get(pick);
      if (pick === "earthquake") { cal!.params.find((p) => p.key === "mag")!.value = Math.round(rnd(6.6, 8.4) * 10) / 10; cal!.start(); }
      else if (cal) cal.start(); else (ctx.calamities.get("flood") as any).launch(pick, rnd(0.6, 0.95));
      if (pick === "volcano" || pick === "bridge") return;
      if (pick !== "surge" && pick !== "tsunami" && pick !== "dam") frame(ctx.epicenter.x, ctx.epicenter.z, 1250, rnd(150, 230), 26);
      else frame(100, 480, 1500, 195, 22);
    };
    const resetAll = () => {
      for (const c of ctx.calamities.values()) c.reset();
      view.resetAll(); ctx.fires.reset(); ctx.destruction.reset(); debris.clear(); smoke.clear(); fireP.clear(); flood.reset(); flood.updateGpu(0); traffic.reset();
      Object.assign(stats, { collapsed: 0, damaged: 0, burning: 0, floodedKm2: 0, maxDepth: 0, exposed: 0, magnitude: 0, peakGround: 0, saved: 0, casualties: 0, evacuated: 0, rescued: 0 }); landmarks.reset(); structures.reset(); grid.reset(); secondary.reset(); defend.resetRun(); ctx.sys.plume = null; traffic.freeze(false); rig.chase = null; rescue.reset(); responders.reset(); civic.reset(); metro.reset(); riverLife.reset(); crowd.reset(); crowd.hazard = null; ui?.resetReport(); chaos = false; ctx.slowmo = 1;
      env.stormTarget = 0; rain.amount = 0; U.uWet.value = 0; U.uWind.value = 0; ctx.alertLevel = 0; ctx.epicenter = null; marker.visible = false; picking = false; ui.cancelPick(); ctx.audio.siren(false);
      ctx.log("City restored", "info");
    };
    const ICON_D: Record<string, string> = { sandbag: '<path d="M3 18h18M5 14h14M8 10h8M10 6h4"/>', firebreak: '<path d="M4 12h16M7 6v12M17 6v12M12 3l2 3h-4zM12 21l2-3h-4z"/>', siren: '<path d="M6 20h12M8 20v-6a4 4 0 018 0v6M12 3v3M4 8l2 2M20 8l-2 2"/>', crew: '<path d="M3 20V10l9-6 9 6v10zM9 20v-6h6v6M12 7v3M10.5 8.5h3"/>', fire: '<path d="M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-3-1-5 1-9z"/>', police: '<path d="M12 3l7 3v6c0 4-3 7-7 9-4-2-7-5-7-9V6z"/>', hospital: '<path d="M4 20V8h16v12zM12 11v6M9 14h6M9 8V4h6v4"/>', dispatch: '<path d="M12 21s-6-6-6-11a6 6 0 0112 0c0 5-6 11-6 11zM12 8v4M10 10h4"/>', mission: '<path d="M5 21V4M5 5h12l-2 4 2 4H5"/>', clear: '<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>' };
    const followIdx: Record<string, number> = {}; let statsT = 0; const statsEl = Object.assign(document.createElement("div"), { id: "citystats" }); document.body.appendChild(statsEl); const missions = new Missions(ctx, resetAll, () => city.buildings.length);
    const ui: Ui = new Ui(ctx, {
      reset: resetAll, pickEpicenter: (on) => { picking = on; if (!on) marker.visible = !!ctx.epicenter; }, goHome: home,
      frame: (x, z) => frame(x, z, 1150, 200, 28),
      peopleScale: city.population / crowd.N,
      flyToXZ: (x, z, d) => { if (d) rig.flyTo(new THREE.Vector3(x, gAt(x, z) + d * 0.05, z), d, ((rig.yaw * 180) / Math.PI + 38 + 360) % 360, 17, 5.2); else rig.flyTo(new THREE.Vector3(x, gAt(x, z), z), 1100, (rig.yaw * 180) / Math.PI, 30, 2.8); },
      follow: (what) => {
        const gnd = (x: number, z: number) => Math.max(0, groundY(x, z));
        const list = () => (what === "heli" ? rescue.positions().map((p) => ({ x: p.x, y: p.y, z: p.z, h: p.yaw })) : responders.positions().filter((p) => p.k === what).map((p) => ({ x: p.x, y: gnd(p.x, p.z) + 2.5, z: p.z, h: p.heading })));
        const names: Record<string, string> = { heli: "helicopters", truck: "fire trucks", ambulance: "ambulances", police: "police cars" };
        const n = list().length; if (!n) { ctx.banner(`No ${names[what]} deployed yet — start a disaster`, 1800); return; }
        followIdx[what] = ((followIdx[what] ?? -1) + 1) % n; const pick = () => { const l = list(); return l.length ? l[Math.min(followIdx[what], l.length - 1)] : null; };
        const air = what === "heli";
        rig.startChase(() => { const p = pick(); return p ? new THREE.Vector3(p.x, p.y, p.z) : null; }, { dist: air ? 70 : 34, pitch: air ? 0.24 : 0.2, yaw: () => { const p = pick(); return p ? Math.PI - p.h : null; } });
        ctx.banner(`${air ? "Helicopter" : what === "truck" ? "Fire truck" : what === "ambulance" ? "Ambulance" : "Police car"} ${followIdx[what] + 1} of ${n}`, 1300);
      },
      places: () => [{ name: "Command Center", x: civic.get("hq").x, z: civic.get("hq").z, walk: true, d: 190 }, { name: "City Hall", x: civic.get("hall").x, z: civic.get("hall").z, walk: true, d: 170 }, { name: "Stadium", x: -136, z: 115, d: 230 }, { name: "Kestrel Fair", x: 880, z: 315, d: 190 }, { name: "Suspension bridge", x: structures.bridge.cx, z: structures.bridge.z, d: 330 }, { name: "Power plant", x: -808, z: 315, d: 300 }, { name: "Airport", x: structures.airport.x, z: structures.airport.z, d: 430 }, { name: "Metro, Downtown", x: 150, z: 262, d: 160 }],
      walkAt: (x, z) => { rig.set(new THREE.Vector3(x, gAt(x, z), z + 30), 120, 0, 25, true); rig.setMode("walk"); ui.setCameraMode("walk"); },
      markers: () => [...civic.markers(), ...districts.markers(), ...metro.markers(), ...defend.markers(), ...rescue.positions().map((p) => ({ x: p.x, z: p.z, c: "#ffffff", r: 2.6 })), ...responders.positions().map((p) => ({ x: p.x, z: p.z, c: p.k === "truck" ? "#ff4040" : p.k === "police" ? "#5b8cff" : p.k === "repair" ? "#ffa020" : p.k === "bus" ? "#ffe45c" : "#40d0ff", r: 2 }))],
      extras: [
        { id: "chaos", name: "Chaos Mode", icon: '<path d="M13 2L4 14h6l-1 8 9-12h-6z"/>', hue: 280, place: false, tab: "manmade", on: () => chaos, run: () => { chaos = !chaos; chaosT = 0.5; ctx.banner(chaos ? "CHAOS MODE" : "CHAOS OFF", 1800); } },
        ...([["sandbag", "Sandbags", 15, 45], ["firebreak", "Firebreak", 20, 330], ["siren", "Siren", 10, 50], ["crew", "Crew base", 25, 140], ["fire", "Fire station", 30, 8], ["police", "Police station", 25, 220], ["hospital", "Hospital", 35, 0]] as const).map(([k, n, cost, hue]) => ({
          id: k, name: n, sub: `${cost} pts`, icon: ICON_D[k], hue, place: true, frame: false, tab: "defend" as const,
          run: () => { const e = ctx.epicenter; if (e) defend.place(k, e.x, e.z); ctx.epicenter = null; marker.visible = false; } })),
        { id: "dispatch", name: "Dispatch", sub: "send a unit", icon: ICON_D.dispatch, hue: 48, place: true, frame: false, tab: "defend" as const, run: () => { const e = ctx.epicenter; if (e) ctx.banner(responders.dispatch(e.x, e.z), 1500); ctx.epicenter = null; marker.visible = false; } },
        { id: "mission", name: "Mission", sub: "scored scenario", icon: ICON_D.mission, hue: 160, place: false, tab: "defend" as const, on: () => missions.phase === "prep" || missions.phase === "run", run: () => missions.next() },
        { id: "clear", name: "Clear all", sub: "refund", icon: ICON_D.clear, hue: 0, place: false, tab: "defend", run: () => { defend.clear(); ctx.banner("Defences cleared", 1200); } },
      ],
      help: () => { if (!tour.running) tour.start(); },
      sound: () => { ctx.audio.start(); ctx.audio.setMuted(!ctx.audio.muted); return !ctx.audio.muted; },
      budget: () => ({ left: defend.left, total: defend.total }),
      scoreboard: () => defend.score(),
      notes: () => [...secondary.notes(), ...(metro.halted ? ["Metro service suspended"] : []), ...(responders.sheltered ? [`${responders.sheltered} people sheltered at the stadium by evacuation buses`] : []), ...(responders.admitted ? [`Hospitals: ${Math.round(responders.admitted)}/${responders.hospitalCapacity} patients${responders.admitted > responders.hospitalCapacity ? " (over capacity, triage diverting)" : ""}`] : []), ...(responders.lowPressure ? ["Low water pressure slowed fire crews"] : [])],
      cameraMode: (m) => { rig.setMode(m as any); ui.setCameraMode(m); },
      screenshot: () => { composer.render(); canvas.toBlob((b) => { if (!b) return; const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = `aftershock_${Date.now()}.png`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }); },
    });
    rig.onMode = (m) => ui.setCameraMode(m);
    const tour = new Tour($("hud"), [
      { title: "Welcome to Kestrel Bay", text: "A living coastal city with a stadium, power station, airport, harbour and a volcano on the horizon. Your job: break it, or protect it.", enter: () => home(), ms: 4500 },
      { title: "Pick a disaster", text: "Natural and Man-made tabs hold the calamities. Press one, then click the map to unleash it. Keys 1-9 work too; Tab switches category.", target: "#tabs", enter: () => ui.setTab("natural"), ms: 4800 },
      { title: "Defend first", text: "Spend a budget on sandbags, firebreaks, sirens and crew bases before disaster strikes. The aftermath report counts the people you saved.", target: "#tabs .tab:nth-child(3)", enter: () => ui.setTab("defend"), ms: 4800 },
      { title: "Get close", text: "Director auto-cuts between shots, Drone flies, Walk puts you on the street among the ruins. Heli cam rides a rescue helicopter.", target: "#tools", enter: () => ui.setTab("natural"), ms: 4800 },
      { title: "Ready", text: "Click the map after choosing a disaster, and turn the sound on for the full effect. Press ? any time to see this again.", ms: 3600 },
    ], () => { ui.setTab("natural"); });

    ctx.log = (m, l) => ui.log(m, l); ctx.banner = (m, ms) => ui.banner(m, ms);
    ctx.log(`${city.buildings.length} buildings · ${city.population.toLocaleString()} residents and workers modelled`, "info");
    env.onStrike = () => { const t = rig.target; lightning.strike(t.x + (Math.random() - 0.5) * 1400, t.z + (Math.random() - 0.5) * 1400); setTimeout(() => ctx.audio.thunder(0.6), 500 + Math.random() * 1500); };

    applyQuality(qName);
    (window as any).__dbg = { districts, metro, civic, waterfront, bloom, grade, ctx, env, rig, flood, view, scene, renderer, camera, city, resetAll, landmarks, rescue, responders, crowd, ui, groundY, structures, grid, secondary, defend, director, tour };
    await step("Compiling shaders", 0.92);
    renderer.compile(scene, camera);

    let lowT = 0; let slow = 1; const v2 = new THREE.Vector2(); let last = performance.now(), fps = 60;
    const loop = (now: number) => {
      requestAnimationFrame(loop);
      const raw = (window as any).__fixedDt ?? Math.max(0, Math.min(0.25, (now - last) / 1000)); let dt = Math.min(0.05, raw) * ((window as any).__speed ?? 1); last = now; fps += (1 / Math.max(raw, 1e-3) - fps) * 0.05;
      // auto-quality: if the frame rate stays low for a few seconds, step the graphics down one tier
      if (document.visibilityState === "visible" && raw < 0.2) { lowT = fps < 26 ? lowT + raw : 0; if (lowT > 4 && qName !== "Low") { const order = ["Ultra", "High", "Medium", "Low"]; applyQuality(order[Math.min(3, order.indexOf(qName) + 1)]); lowT = -3; fps = 40; } }
      { let on = stats.burning > 0 || stats.collapsed > 0 || flood.active; for (const c of ctx.calamities.values()) if (c.running) on = true; env.dramaTarget = on ? 1 : 0; }
      // cinematic slow-motion: calamities request ctx.slowmo, the simulation eases toward it
      const real = dt; slow += (ctx.slowmo - slow) * Math.min(1, real * 5); dt = real * slow;
      { let on = stats.burning > 0 || stats.collapsed > 0 || flood.active; for (const c of ctx.calamities.values()) if (c.running) on = true; rescue.auto(dt, on); civic.update(dt, on); }
      metro.update(dt); riverLife.update(dt); waterfront.update(dt); districts.update(dt);
      env.focus.copy(rig.target); env.update(real); landmarks.update(dt); structures.update(dt); extras.update(dt); grid.update(dt); secondary.update(dt); defend.update(dt); missions.update(dt);
      statsT -= real; if (statsT <= 0) { statsT = 0.5; const out = grid.outageKm2, power = Math.max(0, Math.round(100 - (out / 5.8) * 100)), water = Math.round(100 * Math.min(1, ...[...ctx.sys.grid.zones.map((q: { amt: number }) => 1 - 0.65 * q.amt), 1])), alive = Math.max(0, city.population - Math.round(stats.casualties * (city.population / crowd.N) * 0.2)), hosp = Math.round(responders.admitted), cap = responders.hospitalCapacity;
        statsEl.innerHTML = `<b>CITY</b><span>Population</span><i>${alive.toLocaleString()}</i><span>Power</span><i class="${power < 70 ? "bad" : ""}">${power}%</i><span>Water</span><i class="${water < 70 ? "bad" : ""}">${water}%</i><span>Hospitals</span><i class="${hosp > cap ? "bad" : ""}">${hosp}/${cap}</i><span>Units out</span><i>${responders.count}</i><span>Missions</span><i>${missions.status() || "none"}</i>`; } director.update(real); soundscape.update(dt, real, slow); rescue.update(dt);
      { let on = stats.burning > 0 || stats.collapsed > 0 || flood.active; for (const c of ctx.calamities.values()) if (c.running) on = true; responders.update(dt, on); }
      { const tor = ctx.calamities.get("tornado") as any; let hz: { x: number; z: number; r: number } | null = null;
        for (const cal of ctx.calamities.values()) if (cal.running && cal.hazard) { hz = cal.hazard; break; }
        if (hz) { /* from a calamity */ } else if (tor?.running) hz = { x: tor.pos.x, z: tor.pos.z, r: 520 }; else if (ctx.calamities.get("atomic")?.running || ctx.calamities.get("meteor")?.running || ctx.calamities.get("explosion")?.running || ctx.calamities.get("earthquake")?.running || ctx.calamities.get("firestorm")?.running) { const e = ctx.epicenter ?? { x: 60, z: 280 }; hz = { x: e.x, z: e.z, r: ctx.calamities.get("atomic")?.running ? 1500 : ctx.calamities.get("meteor")?.running ? 1200 : ctx.calamities.get("earthquake")?.running ? 700 : 600 }; } else if (flood.active) hz = { x: 100, z: 900, r: 900 };
        if (hz) crowd.hazard = hz; else if (stats.burning === 0) crowd.hazard = null; crowd.update(dt); }
      if (chaos) { chaosT -= dt; if (chaosT <= 0) { chaosT = rnd(9, 14); chaosStrike(); } }
      for (const c of ctx.calamities.values()) c.update(dt);
      ctx.destruction.update(dt); ctx.fires.update(dt); flood.advance(dt);
      traffic.update(dt, 0);
      const sc = camera.projectionMatrix.elements[5] * renderer.getDrawingBufferSize(v2).y * 0.5;
      smoke.update(dt, sc); fireP.update(dt, sc); debris.update(dt); rain.update(camera.position); lightning.update(dt);
      ctx.audio.rain(rain.amount);
      ctx.alertLevel = Math.max(0, ctx.alertLevel - dt * 0.01);
      const ph = (now % 2000) / 2000; ring.scale.setScalar(1 + ph * 1.5); ringMat.opacity = 0.9 * (1 - ph); beam.visible = marker.visible;
      rig.update(real); ui.update(real);
      env.sky.position.copy(camera.position); env.clouds.position.copy(camera.position); 
      env.sun.target.position.set(0, 0, 0); env.sun.target.updateMatrixWorld();
      grade.uniforms.uTime.value = now * 0.001; grade.uniforms.uShake.value = clamp(rig.shake / 4, 0, 1); grade.uniforms.uAlert.value = clamp(ctx.alertLevel, 0, 3); grade.uniforms.uStorm.value = env.storm; grade.uniforms.uDrama.value = env.drama; grade.uniforms.uRes.value.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio());
      composer.render(); (window as any).__afterRender?.(); // hook used to record promo footage
      (window as any).__fps = fps;
    };
    requestAnimationFrame(loop);
    $("loading").style.display = "none";
    { let seen = "1"; try { seen = localStorage.getItem("aftershock-tour") ?? ""; } catch { /* ignore */ } if (!seen) setTimeout(() => tour.start(), 1500); }
  } catch (e: any) { console.error(e); const er = $("loadErr"); er.hidden = false; er.textContent = String(e?.stack ?? e); }
}
main();
