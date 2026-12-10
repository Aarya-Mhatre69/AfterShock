export interface TourStep { title: string; text: string; target?: string; enter?: () => void; ms?: number }

/** A 20-second guided intro: a spotlight moves over the real controls while a card explains them. Auto-advances; skippable. */
export class Tour {
  private root: HTMLElement; private card: HTMLElement; private spot: HTMLElement; private i = -1; private timer = 0; private raf = 0; private t0 = 0; private active = false; private dur = 4500;
  constructor(parent: HTMLElement, private steps: TourStep[], private done: () => void) {
    this.root = document.createElement("div"); this.root.id = "tour"; this.root.hidden = true;
    this.root.innerHTML = `<div id="spot"></div><div id="tcard"><small></small><h3></h3><p></p><div class="tbar"><i></i></div><div class="tbtn"><button id="tskip">Skip</button><button id="tnext" class="launch">Next</button></div></div>`;
    parent.append(this.root); this.card = this.root.querySelector("#tcard")!; this.spot = this.root.querySelector("#spot")!;
    (this.root.querySelector("#tskip") as HTMLElement).onclick = () => this.stop();
    (this.root.querySelector("#tnext") as HTMLElement).onclick = () => this.go(this.i + 1);
    addEventListener("keydown", (e) => { if (this.active && (e.key === "Escape")) this.stop(); });
    addEventListener("resize", () => { if (this.active) this.place(); });
  }
  get running() { return this.active; }
  start() { this.active = true; this.root.hidden = false; this.go(0); this.raf = requestAnimationFrame(this.tick); }
  stop() { this.active = false; this.root.hidden = true; cancelAnimationFrame(this.raf); try { localStorage.setItem("aftershock-tour", "1"); } catch { /* private mode */ } this.done(); }
  private go(i: number) {
    if (i >= this.steps.length) { this.stop(); return; }
    this.i = i; const s = this.steps[i]; this.dur = s.ms ?? 4500; this.t0 = performance.now();
    (this.card.querySelector("small") as HTMLElement).textContent = `${i + 1} / ${this.steps.length}`; (this.card.querySelector("h3") as HTMLElement).textContent = s.title; (this.card.querySelector("p") as HTMLElement).textContent = s.text;
    (this.root.querySelector("#tnext") as HTMLElement).textContent = i === this.steps.length - 1 ? "Start" : "Next";
    s.enter?.(); setTimeout(() => this.place(), 60);
  }
  private place() {
    const s = this.steps[this.i], el = s?.target ? (document.querySelector(s.target) as HTMLElement | null) : null;
    if (!el) { this.spot.style.opacity = "0"; this.card.style.top = "auto"; this.card.style.bottom = "26%"; this.card.style.left = "50%"; return; }
    const r = el.getBoundingClientRect(), pad = 8; this.spot.style.opacity = "1";
    Object.assign(this.spot.style, { left: `${r.left - pad}px`, top: `${r.top - pad}px`, width: `${r.width + pad * 2}px`, height: `${r.height + pad * 2}px` });
    const below = r.top < innerHeight / 2; this.card.style.left = `${Math.max(180, Math.min(innerWidth - 180, r.left + r.width / 2))}px`;
    if (below) { this.card.style.top = `${r.bottom + 22}px`; this.card.style.bottom = "auto"; } else { this.card.style.bottom = `${innerHeight - r.top + 22}px`; this.card.style.top = "auto"; }
  }
  private tick = () => {
    if (!this.active) return; const k = Math.min(1, (performance.now() - this.t0) / this.dur);
    ((this.card.querySelector(".tbar i")) as HTMLElement).style.width = `${k * 100}%`;
    if (k >= 1) this.go(this.i + 1); this.raf = requestAnimationFrame(this.tick);
  };
}
