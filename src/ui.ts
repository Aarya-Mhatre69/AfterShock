import type { Ctx } from "./core";
import type { Calamity } from "./calamities/base";
import { CITY_NAME } from "./config";
import { groundY } from "./world/terrain";

export interface UiHooks {
  reset: () => void; screenshot: () => void; pickEpicenter: (on: boolean) => void;
  cameraMode: (m: string) => void; goHome: () => void; frame: (x: number, z: number) => void;
  markers: () => { x: number; z: number; c: string; r: number }[]; flyToXZ: (x: number, z: number, d?: number) => void; follow: (what: string) => void; places: () => { name: string; x: number; z: number; walk?: boolean; d?: number }[]; walkAt: (x: number, z: number) => void; peopleScale: number;
  extras: { id: string; name: string; sub?: string; icon: string; hue: number; place: boolean; tab: Tab; frame?: boolean; on?: () => boolean; run: () => void }[];
  help: () => void; sound: () => boolean; notes: () => string[];
  budget: () => { left: number; total: number } | null;
  scoreboard: () => { total: number; lines: [string, number][] } | null;
}
export type Tab = "natural" | "manmade" | "defend";
const TABS: [Tab, string][] = [["natural", "Natural"], ["manmade", "Man-made"], ["defend", "Defend"]];

interface Entry { cal?: Calamity; id: string; name: string; sub?: string; glyph: string; tab: Tab; place: boolean; run: () => void; hue: number; frame?: boolean; on?: () => boolean }

const h = (s: string) => { const t = document.createElement("template"); t.innerHTML = s.trim(); return t.content.firstElementChild as HTMLElement; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
const ICON: Record<string, string> = {
  cyclone: `<path d="M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 10c0-4 3-6 7-5-3 1-4 3-3 5M12 14c0 4-3 6-7 5 3-1 4-3 3-5M10 12c-4 0-6-3-5-7 1 3 3 4 5 3M14 12c4 0 6 3 5 7-1-3-3-4-5-3"/>`,
  heatwave: `<circle cx="12" cy="9" r="3.4"/><path d="M12 2v2M4.5 5.5L6 7M19.5 5.5L18 7M3 12h2M19 12h2M5 18c2-2 3 2 5 0s3 2 5 0 3 2 4 0"/>`,
  blizzard: `<path d="M12 3v18M4 7.5l16 9M20 7.5l-16 9M9 4l3 2 3-2M9 20l3-2 3 2"/>`,
  earthquake: `<path d="M3 13l4-1 3 5 4-12 3 9 4-2"/>`,
  surge: `<path d="M3 15c3-4 5 4 9 0s5 4 9 0M3 9c3-4 5 4 9 0s5 4 9 0"/>`,
  tsunami: `<path d="M3 19c6 0 8-4 8-9 0-3 2-5 6-5-2 2-2 4 0 6 2 3 3 6 4 8z"/>`,
  dam: `<path d="M4 4h16v6H4zM6 10v10M18 10v10M10 14l2 4 2-4"/>`,
  firestorm: `<path d="M12 3c1 4 5 6 5 11a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-10z"/>`,
  explosion: `<path d="M12 2l2 6 6-2-3 6 5 3-6 1 1 6-5-4-5 4 1-6-6-1 5-3-3-6 6 2z"/>`,
  tornado: `<path d="M4 4h16M6 8h12M8 12h8M10 16h5M12 20h2"/>`,
  meteor: `<circle cx="15" cy="15" r="4"/><path d="M12 12L3 3M12 15L5 12M15 12L12 5"/>`,
  atomic: `<circle cx="12" cy="9" r="5"/><path d="M12 14v7M8 21h8M5 9c0-4 3-6 7-6s7 2 7 6"/>`,
  wildfire: `<path d="M3 20l5-9 3 5 3-8 7 12zM12 3c1 2 2 3 1 5"/>`,
  landslide: `<path d="M3 8l9-4 9 6M5 13l4 2M10 12l5 4M7 18l3 1M14 18l5 1"/>`,
  volcano: `<path d="M3 20l6-11h6l6 11zM10 9L9 4M12 9V3M14 9l1-5"/>`,
  chemical: `<circle cx="12" cy="12" r="3"/><path d="M12 3v6M12 15v6M4 7.5l5.2 3M14.8 13.5l5.2 3M4 16.5l5.2-3M14.8 10.5L20 7.5"/>`,
  bridge: `<path d="M2 17h20M5 17V7M19 17V7M5 7c4 8 10 8 14 0M9 17v-5M12 17v-6M15 17v-5"/>`,
  plane: `<path d="M2 14l8-2 4-9 2 1-2 8 6 2v2l-6-1-2 5h-2l0-5-8-1z"/>`,
  gaschain: `<path d="M3 17h18M5 17c0-5 3-6 3-10 2 2 4 4 3 10M13 17c0-3 2-4 2-7 2 2 3 4 2 7"/>`,
  tower: `<path d="M8 21V6l4-3 4 3v15M8 10h8M8 14h8M3 21h18M19 5l2 3M17 3l1 2"/>`,
  metro: `<rect x="6" y="3" width="12" height="13" rx="3"/><path d="M6 10h12M9 20l-2 2M15 20l2 2M9 13h.01M15 13h.01M12 16v2"/>`,
  missile: `<path d="M5 19l5-5M14 4c3 0 6 3 6 6l-4 4-6-6zM10 14l-2 4 4-2M16 8h.01M4 20l2-1"/>`,
  bio: `<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>`,
  orbital: `<path d="M12 2v12M9 11l3 4 3-4M4 20h16M7 17l-2 3M17 17l2 3"/><circle cx="12" cy="21" r="0.5"/>`,
  cyber: `<path d="M13 2L5 13h6l-2 9 9-12h-6zM3 4l3 3M21 4l-3 3"/>`,
  sandbag: `<path d="M3 18h18M5 14h14M8 10h8M10 6h4"/>`,
  firebreak: `<path d="M4 12h16M7 6v12M17 6v12M12 3l2 3h-4zM12 21l2-3h-4z"/>`,
  siren: `<path d="M6 20h12M8 20v-6a4 4 0 018 0v6M12 3v3M4 8l2 2M20 8l-2 2"/>`,
  crew: `<path d="M3 20V10l9-6 9 6v10zM9 20v-6h6v6M12 7v3M10.5 8.5h3"/>`,
  clear: `<path d="M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13"/>`,
};

/** Minimal HUD: one dock of calamity buttons. Press one, then click the map to place it. */
export class Ui {
  private phone = matchMedia("(max-width: 720px)");
  private panel = h(`<section id="params" hidden></section>`);
  private edits: (() => void)[] = [];
  private root = document.getElementById("hud")!;
  private entries: Entry[] = []; private pending: Entry | null = null; private tab: Tab = "natural"; private dock!: HTMLElement; private tabsEl!: HTMLElement; private hint!: HTMLElement; private chips!: HTMLElement;
  private bannerEl!: HTMLElement; private bannerT = 0; private tip!: HTMLElement; private mini!: HTMLCanvasElement; private miniBg!: HTMLCanvasElement; private miniT = 0; private report!: HTMLElement;
  private activity = 0; private quiet = 0; private reportShown = false; private ran = new Set<string>(); private canvas = document.getElementById("gl")!;

  constructor(private ctx: Ctx, private hooks: UiHooks) {
    this.root.innerHTML = "";
    this.root.append(h(`<header id="brand"><h1>AFTERSHOCK</h1><p>${esc(CITY_NAME)}</p></header>`));
    const tools = h(`<div id="tools"><button id="viewbtn" aria-expanded="false" title="Cameras and places (V)"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg><span id="viewname">Orbit</span><i>&#9662;</i></button><i class="sep"></i><button id="shot" title="Save screenshot">Photo</button><button id="snd" title="Sound on/off (M)" aria-pressed="true">Sound</button><button id="help" title="Guided tour (?)">?</button><button id="reset" class="danger" title="Restore the city">Reset</button>
      <div id="viewpanel" hidden>
        <h4>Camera</h4><div class="vgrid">
          <button data-m="orbit" aria-pressed="true"><b>Orbit</b><small>drag &middot; wheel</small></button><button data-m="cinematic"><b>Director</b><small>auto-cuts &middot; C</small></button>
          <button data-m="fly"><b>Drone</b><small>WASD &middot; F</small></button><button data-m="walk"><b>Walk</b><small>street level &middot; G</small></button></div>
        <h4>Follow</h4><div class="vgrid">
          <button data-f="heli"><b>Helicopter</b><small>H &middot; again = next</small></button><button data-f="truck"><b>Fire truck</b><small>street chase</small></button>
          <button data-f="ambulance"><b>Ambulance</b><small>street chase</small></button><button data-f="police"><b>Police car</b><small>street chase</small></button></div>
        <h4>Go to</h4><div class="vgrid" id="places"><button id="home"><b>Home</b><small>city overview</small></button></div>
      </div></div>`);
    this.root.append(tools);
    const vb = tools.querySelector("#viewbtn") as HTMLElement, vp = tools.querySelector("#viewpanel") as HTMLElement;
    const toggleView = (on?: boolean) => { const o = on ?? vp.hidden; vp.hidden = !o; vb.setAttribute("aria-expanded", String(o)); if (o) { const pl = tools.querySelector("#places")!; pl.querySelectorAll("button[data-p]").forEach((n) => n.remove()); hooks.places().forEach((p, i) => { const b = h(`<button data-p="${i}"><b>${esc(p.name)}</b><small>${p.walk ? "click: fly · shift: walk" : "click to fly"}</small></button>`); b.onclick = (e) => { if (p.walk && (e as MouseEvent).shiftKey) hooks.walkAt(p.x, p.z); else hooks.flyToXZ(p.x, p.z, p.d ?? 300); toggleView(false); }; pl.append(b); }); } };
    vb.onclick = () => toggleView();
    tools.querySelectorAll<HTMLButtonElement>("button[data-m]").forEach((b) => (b.onclick = () => { hooks.cameraMode(b.dataset.m!); toggleView(false); }));
    tools.querySelectorAll<HTMLButtonElement>("button[data-f]").forEach((b) => (b.onclick = () => { hooks.follow(b.dataset.f!); toggleView(false); }));
    (tools.querySelector("#home") as HTMLElement).onclick = () => { hooks.goHome(); toggleView(false); };
    addEventListener("pointerdown", (e) => { if (!vp.hidden && !tools.contains(e.target as Node)) toggleView(false); });
    (tools.querySelector("#shot") as HTMLElement).onclick = () => hooks.screenshot();
    (tools.querySelector("#help") as HTMLElement).onclick = () => hooks.help();
    const snd = tools.querySelector("#snd") as HTMLElement; snd.onclick = () => { const on = hooks.sound(); snd.setAttribute("aria-pressed", String(on)); };
    (tools.querySelector("#reset") as HTMLElement).onclick = () => { this.cancelPick(); hooks.reset(); };

    this.chips = h(`<div id="chips"></div>`); this.root.append(this.chips);
    this.hint = h(`<div id="hint" hidden></div>`); this.root.append(this.hint);
    const wrap = h(`<div id="dockwrap"><div id="tabs"></div><nav id="dock"></nav></div>`); this.root.append(wrap); this.dock = wrap.querySelector("#dock")!; this.tabsEl = wrap.querySelector("#tabs")!;
    wrap.prepend(this.panel);
    this.phone.addEventListener("change", () => { if (this.pending && !this.pending.place) this.cancelPick(); else this.renderDock(); });
    this.tip = h(`<div id="tip">Pick a disaster, then click the map to unleash it &nbsp;&middot;&nbsp; keys 1-9 &nbsp;&middot;&nbsp; Tab switches category &nbsp;&middot;&nbsp; ? tour</div>`); this.root.append(this.tip);
    this.bannerEl = h(`<div id="banner" hidden></div>`); this.root.append(this.bannerEl);
    this.buildMini(); this.report = h(`<section id="report" hidden></section>`); this.root.append(this.report);
    addEventListener("keydown", (e) => {
      if (e.key === "Escape" && this.pending) { this.cancelPick(); return; }
      if (this.panel.contains(e.target as Node) || (e.target as HTMLElement)?.tagName === "INPUT" || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === "KeyH") { hooks.follow("heli"); return; }
      if (e.code === "KeyV") { vb.click(); return; }
      if (e.code === "KeyM") { const on = hooks.sound(); (tools.querySelector("#snd") as HTMLElement).setAttribute("aria-pressed", String(on)); return; }
      if (e.key === "?" || e.code === "Slash") { hooks.help(); return; }
      if (e.code === "Tab") { e.preventDefault(); this.setTab(TABS[(TABS.findIndex((t) => t[0] === this.tab) + 1) % TABS.length][0]); return; }
      const d = e.code.startsWith("Digit") ? Number(e.code.slice(5)) : -1; if (d < 0) return; const ent = this.visible()[(d + 9) % 10]; if (ent) this.choose(ent);
    });
    this.buildEntries(); this.renderDock();
  }

  private buildEntries() {
    const all = [...this.ctx.calamities.values()], E = this.entries;
    const add = (c: Calamity, id: string, name: string, place: boolean, run: () => void, hue: number, tab: Tab = c.category) => E.push({ cal: c, id, name, glyph: ICON[id] ?? ICON[c.id] ?? "", tab, place, run, hue });
    for (const c of all.filter((x) => x.category === "natural")) {
      if (c.id === "flood") {
        const f = c as unknown as { launch(m: string, i: number): void };
        ([["surge", "Storm Surge", 200], ["tsunami", "Tsunami", 190], ["dam", "Dam Burst", 210]] as const).forEach(([m, n, hue]) => add(c, m, n, false, () => f.launch(m, this.phone.matches ? c.p("sev") : 1), hue));
      } else add(c, c.id, c.name, c.needsEpicenter, () => c.start(), c.hue ?? 40);
    }
    for (const c of all.filter((x) => x.category === "manmade")) add(c, c.id, c.name, c.needsEpicenter, () => c.start(), c.hue ?? (c.id === "atomic" ? 8 : 20));
    for (const x of this.hooks.extras) E.push({ id: x.id, name: x.name, sub: x.sub, glyph: x.icon, tab: x.tab, place: x.place, run: x.run, hue: x.hue, frame: x.frame, on: x.on });
  }

  private visible() { return this.entries.filter((e) => e.tab === this.tab); }
  setTab(t: Tab) { if (t === this.tab) return; this.cancelPick(); this.tab = t; this.renderDock(); }
  private renderDock() {
    this.edits = []; this.panel.replaceChildren(); this.panel.hidden = true;
    if (this.phone.matches && this.pending) this.renderParams(this.pending);
    this.tabsEl.innerHTML = "";
    for (const [id, label] of TABS) { const b = h(`<button class="tab" aria-pressed="${id === this.tab}">${label}</button>`); b.onclick = () => this.setTab(id); this.tabsEl.append(b); }
    const bd = h(`<span id="budget" hidden></span>`); this.tabsEl.append(bd);
    this.dock.innerHTML = "";
    this.visible().forEach((e, i) => {
      const b = h(`<button class="dk" style="--hue:${e.hue}" aria-pressed="${this.pending === e || !!e.on?.()}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${e.glyph}</svg><span>${esc(e.name)}</span>${e.sub ? `<small>${esc(e.sub)}</small>` : ""}<kbd>${(i + 1) % 10}</kbd></button>`);
      b.onclick = () => this.choose(e); this.dock.append(b);
    });
  }

  private renderParams(e: Entry) {
    const panel = this.panel, c = e.cal; panel.hidden = false;
    const head = h(`<div><b>${esc(e.name)}</b>${e.place ? "<span>Tap map to place</span>" : '<button class="launch">Start</button>'}<button>Cancel</button></div>`);
    (head.lastElementChild as HTMLElement).onclick = () => this.cancelPick();
    const start = head.querySelector<HTMLButtonElement>(".launch");
    if (start) start.onclick = () => { this.edits.forEach((apply) => apply()); this.cancelPick(); e.run(); };
    panel.append(head);
    if (!c) return;

    // Keep edits local until placement or Start, including when the same calamity is already running.
    for (const p of c.params) {
      const value = c.id === "flood" && p.key === "sev" ? 1 : p.value;
      const row = h(`<label>${esc(p.label)}<input type="range" min="${p.min}" max="${p.max}" step="${p.step}" value="${value}"><span aria-hidden="true"></span></label>`);
      const input = row.querySelector("input")!;
      const show = () => {
        const v = input.valueAsNumber, text = p.format?.(v) ?? String(v);
        const formatted = p.unit && !text.endsWith(p.unit) ? `${text} ${p.unit}` : text;
        row.querySelector("span")!.textContent = formatted; input.setAttribute("aria-valuetext", formatted);
      };
      input.oninput = show; show(); panel.append(row);
      this.edits.push(() => { p.value = input.valueAsNumber; });
    }
    for (const t of c.toggles) {
      const row = h(`<label><input type="checkbox">${esc(t.label)}</label>`), input = row.querySelector("input")!;
      input.checked = t.value; panel.append(row); this.edits.push(() => { t.value = input.checked; });
    }
    // Each flood scenario already has its own dock button.
    if (c.id !== "flood") for (const o of c.options) {
      const row = h(`<label>${esc(o.label)}<select></select></label>`), select = row.querySelector("select")!;
      for (const opt of o.options) select.add(new Option(opt.label, opt.value));
      select.value = o.value; panel.append(row); this.edits.push(() => { o.value = select.value; });
    }
  }

  private choose(e: Entry) {
    this.ctx.audio.start(); this.tip.hidden = true;
    if (this.pending === e) { this.cancelPick(); return; }
    this.cancelPick();
    if (!e.place && !(this.phone.matches && e.cal)) { e.run(); this.renderDock(); return; }
    this.pending = e;
    if (e.place) {
      this.hooks.pickEpicenter(true); this.canvas.style.cursor = "crosshair";
      this.hint.hidden = false; this.hint.textContent = `Click the map to place: ${e.name}  ·  Esc to cancel`;
    }
    this.renderDock();
  }

  /** called by main once the user clicked the map */
  epicenterSet() {
    this.edits.forEach((apply) => apply());
    const e = this.pending; this.pending = null; this.hint.hidden = true; this.canvas.style.cursor = ""; this.renderDock();
    if (!e) return;
    this.hooks.pickEpicenter(false);
    const p = this.ctx.epicenter; if (p && e.frame !== false) this.hooks.frame(p.x, p.z);
    e.run();
  }
  cancelPick() { this.pending = null; this.hint.hidden = true; this.canvas.style.cursor = ""; this.hooks.pickEpicenter(false); this.renderDock(); }

  setCameraMode(m: string) {
    if (m === "walk" || m === "fly") { this.hint.hidden = false; this.hint.textContent = m === "walk" ? "WASD walk  \u00b7  drag to look  \u00b7  Shift run  \u00b7  Space jump  \u00b7  V crouch  \u00b7  Esc exit" : "WASD fly  \u00b7  drag to look  \u00b7  Space/Q up/down  \u00b7  Shift boost  \u00b7  Z slow  \u00b7  wheel speed  \u00b7  Esc exit"; setTimeout(() => { if (!this.pending) this.hint.hidden = true; }, 5000); } this.root.querySelectorAll<HTMLButtonElement>("#tools button[data-m]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.m === m))); { const n = this.root.querySelector("#viewname"); if (n) n.textContent = ({ orbit: "Orbit", cinematic: "Director", fly: "Drone", walk: "Walk" } as Record<string, string>)[m] ?? m; } }
  log(_msg: string, _level: "info" | "warn" | "alert" = "info") { /* intentionally silent: keep the screen clear */ }
  clearLog() {}
  banner(msg: string, ms = 2500) { this.bannerEl.hidden = false; this.bannerEl.textContent = msg; this.bannerEl.classList.remove("show"); void this.bannerEl.offsetWidth; this.bannerEl.classList.add("show"); this.bannerT = ms / 1000; }

  // ---------------- minimap ----------------
  private readonly MS = 190;
  private buildMini() {
    const wrap = h(`<div id="mini" title="Click to fly there"><canvas width="${this.MS}" height="${this.MS}"></canvas></div>`); this.root.append(wrap);
    this.mini = wrap.querySelector("canvas") as HTMLCanvasElement;
    const bg = document.createElement("canvas"); bg.width = bg.height = this.MS; this.miniBg = bg; const g = bg.getContext("2d")!, img = g.createImageData(this.MS, this.MS);
    for (let j = 0; j < this.MS; j++) for (let i = 0; i < this.MS; i++) {
      const x = (i / this.MS - 0.5) * 2600, z = (j / this.MS - 0.5) * 2600, y = groundY(x, z), k = (j * this.MS + i) * 4;
      const c = y < -0.2 ? [22, 52, 78] : y < 2.4 ? [150, 150, 128] : y < 14 ? [66, 92, 80] : [48, 70, 62];
      img.data[k] = c[0]; img.data[k + 1] = c[1]; img.data[k + 2] = c[2]; img.data[k + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    this.mini.addEventListener("pointerdown", (e) => { const r = this.mini.getBoundingClientRect(); this.hooks.flyToXZ(((e.clientX - r.left) / r.width - 0.5) * 2600, ((e.clientY - r.top) / r.height - 0.5) * 2600); });
  }
  private drawMini() {
    const c = this.ctx, g = this.mini.getContext("2d")!, S = this.MS, k = S / 2600, X = (x: number) => (x / 2600 + 0.5) * S;
    g.drawImage(this.miniBg, 0, 0);
    if (c.flood.active) { g.fillStyle = "rgba(70,150,255,.55)"; for (let j = 0; j < 52; j++) for (let i = 0; i < 52; i++) { const x = (i / 52 - 0.5) * 2600, z = (j / 52 - 0.5) * 2600; if (z > 800 || Math.abs(x) > 1260) continue; if (c.flood.depthAt(x, z) > 0.3) g.fillRect(X(x), X(z), S / 52 + 1, S / 52 + 1); } }
    const bs = c.city.buildings, st = c.view.state;
    for (let i = 0; i < bs.length; i++) {
      const b = bs[i], s = st[i]; g.fillStyle = s.collapse ? "#ff4d4d" : s.fire > 0 && s.fire < 1.5 ? "#ffa133" : s.fire >= 1.5 ? "#7b4040" : s.damage > 0.3 ? "#d9c36a" : "#9fb4c6";
      const sz = b.h > 60 ? 2.2 : 1.5; g.fillRect(X(b.x) - sz / 2, X(b.z) - sz / 2, sz, sz);
    }
    for (const m of this.hooks.markers()) { g.fillStyle = m.c; g.beginPath(); g.arc(X(m.x), X(m.z), m.r, 0, 6.283); g.fill(); }
    if (c.epicenter) { const ph = (performance.now() % 1400) / 1400; g.strokeStyle = `rgba(255,90,60,${1 - ph})`; g.lineWidth = 1.5; g.beginPath(); g.arc(X(c.epicenter.x), X(c.epicenter.z), 3 + ph * 14, 0, 6.283); g.stroke(); }
    const t = c.rig.target, yaw = c.rig.yaw; g.save(); g.translate(X(t.x), X(t.z)); g.rotate(yaw); g.fillStyle = "rgba(255,255,255,.9)"; g.beginPath(); g.moveTo(0, -7); g.lineTo(4.5, 4); g.lineTo(-4.5, 4); g.closePath(); g.fill(); g.restore();
    void k;
  }

  // ---------------- aftermath report ----------------
  private monitor(dt: number) {
    const c = this.ctx; let active = c.stats.burning > 0;
    for (const cal of c.calamities.values()) if (cal.running) { active = true; this.ran.add(cal.name); }
    if (active) { this.activity += dt; this.quiet = 0; if (this.reportShown) { this.reportShown = false; this.report.hidden = true; } }
    else if (this.activity > 12) this.quiet += dt;
    const s = c.stats, harmed = s.collapsed > 0 || s.floodedKm2 > 0.05 || s.casualties > 0;
    if (!this.reportShown && this.quiet > 9 && harmed) this.showReport();
  }
  private showReport() {
    const c = this.ctx, s = c.stats, f = this.hooks.peopleScale, total = c.city.buildings.length;
    const cas = Math.round(s.casualties * f * 0.2), evac = Math.round(s.evacuated * f * 0.8), resc = s.rescued * 6;
    const loss = s.collapsed / total, score = Math.round(100 - 140 * loss - 150 * (s.casualties / 760) + Math.min(20, s.saved * 0.3 + s.rescued * 0.02));
    const grade = score >= 85 ? "S" : score >= 70 ? "A" : score >= 55 ? "B" : score >= 40 ? "C" : "D", names = [...this.ran].join(" · ") || "Disaster";
    const fm = (n: number) => n.toLocaleString();
    this.report.innerHTML = `<div class="rhead"><div><small>AFTERMATH</small><h2>${esc(names)}</h2></div><div class="grade g${grade}">${grade}</div></div>
      <div class="rgrid"><div><b>${fm(s.collapsed)}</b><span>buildings lost</span></div><div><b>${fm(s.saved)}</b><span>fires put out</span></div><div><b>${fm(evac)}</b><span>evacuated</span></div><div><b>${fm(resc)}</b><span>rescued by crews</span></div><div class="bad"><b>${fm(cas)}</b><span>est. casualties</span></div><div><b>${s.floodedKm2.toFixed(1)} km&sup2;</b><span>flooded</span></div></div>
      ${this.notesHtml()}${this.scoreHtml()}
      <div class="rbtn"><button id="rkeep">Keep exploring</button><button id="rreset" class="launch">Rebuild city</button></div>`;
    this.report.hidden = false; this.reportShown = true;
    (this.report.querySelector("#rkeep") as HTMLElement).onclick = () => (this.report.hidden = true);
    (this.report.querySelector("#rreset") as HTMLElement).onclick = () => { this.report.hidden = true; this.cancelPick(); this.hooks.reset(); };
  }
  private notesHtml() { const n = this.hooks.notes(); return n.length ? `<div class="notes">${n.map((x) => `<span>${esc(x)}</span>`).join("")}</div>` : ""; }
  private scoreHtml() {
    const sb = this.hooks.scoreboard(); if (!sb) return "";
    return `<div class="score"><div class="sh"><span>Your defences</span><b>~${sb.total.toLocaleString()} people protected</b></div>${sb.lines.map(([n, v]) => `<div class="sl"><span>${esc(n)}</span><b>${v.toLocaleString()}</b></div>`).join("")}</div>`;
  }
  /** called after the city is reset */
  resetReport() { this.activity = 0; this.quiet = 0; this.reportShown = false; this.report.hidden = true; this.ran.clear(); }

  private lastChips = "";
  update(dt: number) {
    { const b = this.hooks.budget(), el = this.tabsEl.querySelector<HTMLElement>("#budget"); if (el) { el.hidden = !b || this.tab !== "defend"; if (b) el.innerHTML = `Budget <b>${b.left}</b> / ${b.total}`; } }
    this.monitor(dt); this.miniT -= dt; if (this.miniT <= 0) { this.miniT = 0.35; this.drawMini(); }
    if (this.bannerT > 0) { this.bannerT -= dt; if (this.bannerT <= 0) this.bannerEl.hidden = true; }
    const s = this.ctx.stats, parts: string[] = [];
    if (s.collapsed) parts.push(`<b>${s.collapsed}</b> collapsed`);
    if (s.burning) parts.push(`<b>${s.burning}</b> burning`);
    if (s.saved) parts.push(`<b>${s.saved}</b> saved`);
    if (s.evacuated) parts.push(`<b>${s.evacuated}</b> sheltered`);
    if (s.floodedKm2 > 0.01) parts.push(`<b>${s.floodedKm2.toFixed(1)}</b> km² flooded`);
    const html = parts.map((p) => `<span>${p}</span>`).join(""); if (html !== this.lastChips) { this.lastChips = html; this.chips.innerHTML = html; }
    const al = document.getElementById("alert"); if (al) al.style.opacity = String(Math.min(0.55, this.ctx.alertLevel * 0.14 * (0.6 + 0.4 * Math.sin(performance.now() * 0.004))));
  }
}
