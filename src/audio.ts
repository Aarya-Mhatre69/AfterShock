/** Fully procedural soundscape (no assets): rumble, rain, water, collapses, thunder, sirens. */
export class AudioEngine {
  private ac: AudioContext | null = null; private master!: GainNode; private noise!: AudioBuffer;
  private rumbleG!: GainNode; private waterG!: GainNode; private rainG!: GainNode; private sirenG!: GainNode; private sirenP!: StereoPannerNode; sirenLevel = 1; private sirenOsc!: OscillatorNode; private sirenLfo!: OscillatorNode;
  private rotorG!: GainNode; private windG!: GainNode; private humG!: GainNode; private lp!: BiquadFilterNode;
  muted = false; sirenOn = false;

  start() {
    if (this.ac) { void this.ac.resume(); return; }
    try {
      const ac = (this.ac = new AudioContext()); this.master = ac.createGain(); this.master.gain.value = this.muted ? 0 : 0.7; this.lp = ac.createBiquadFilter(); this.lp.type = "lowpass"; this.lp.frequency.value = 20000; this.master.connect(this.lp); this.lp.connect(ac.destination);
      const n = ac.sampleRate * 3, buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0); let last = 0;
      for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } this.noise = buf;
      const loop = (filterType: BiquadFilterType, freq: number, q = 0.7) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const f = ac.createBiquadFilter(); f.type = filterType; f.frequency.value = freq; f.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(f); f.connect(g); g.connect(this.master); s.start(); return g; };
      this.rumbleG = loop("lowpass", 110); this.waterG = loop("bandpass", 350, 0.5); this.rainG = loop("highpass", 2200, 0.4);
      this.sirenOsc = ac.createOscillator(); this.sirenOsc.type = "sawtooth"; this.sirenOsc.frequency.value = 700; this.sirenLfo = ac.createOscillator(); this.sirenLfo.frequency.value = 0.16;
      const lg = ac.createGain(); lg.gain.value = 260; this.sirenLfo.connect(lg); lg.connect(this.sirenOsc.frequency);
      const sf = ac.createBiquadFilter(); sf.type = "lowpass"; sf.frequency.value = 1400; this.sirenG = ac.createGain(); this.sirenG.gain.value = 0; this.sirenOsc.connect(sf); sf.connect(this.sirenG); this.sirenP = ac.createStereoPanner(); this.sirenG.connect(this.sirenP); this.sirenP.connect(this.master); this.sirenOsc.start(); this.sirenLfo.start();
      // helicopter rotor: low noise chopped by an 8 Hz LFO
      { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 240; const chop = ac.createGain(); chop.gain.value = 0.5; const lfo = ac.createOscillator(); lfo.type = "sine"; lfo.frequency.value = 8.5; const lg2 = ac.createGain(); lg2.gain.value = 0.5; lfo.connect(lg2); lg2.connect(chop.gain); this.rotorG = ac.createGain(); this.rotorG.gain.value = 0; s.connect(f); f.connect(chop); chop.connect(this.rotorG); this.rotorG.connect(this.master); s.start(); lfo.start(); }
      this.windG = loop("bandpass", 520, 0.35); this.humG = loop("lowpass", 160);
    } catch { this.ac = null; }
  }
  private ramp(g: GainNode, v: number, t = 0.15) { if (this.ac) g.gain.setTargetAtTime(v, this.ac.currentTime, t); }
  rumble(l: number) { if (this.ac) this.ramp(this.rumbleG, l * 2.2); }
  water(l: number) { if (this.ac) this.ramp(this.waterG, l * 0.9, 0.5); }
  rain(l: number) { if (this.ac) this.ramp(this.rainG, l * 0.35, 0.6); }
  siren(on: boolean) { this.sirenOn = on; if (this.ac) this.ramp(this.sirenG, on ? 0.035 * this.sirenLevel : 0, 0.4); }
  /** spatial siren: pan (-1 left .. 1 right) and loudness (0..1) from the nearest emergency vehicle */
  sirenSpatial(pan: number, level: number) { if (!this.ac || !this.sirenP) return; this.sirenLevel = level; this.sirenP.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), this.ac.currentTime, 0.12); if (this.sirenOn) this.ramp(this.sirenG, 0.045 * level, 0.25); }
  rotor(l: number) { if (this.ac) this.ramp(this.rotorG, l * 1.1, 0.3); }
  wind(l: number) { if (this.ac) this.ramp(this.windG, l * 0.7, 0.8); }
  hum(l: number) { if (this.ac) this.ramp(this.humG, l * 0.55, 1.5); }
  /** muffle everything (slow-motion): 0 = clear, 1 = underwater */
  muffle(k: number) { if (this.ac) this.lp.frequency.setTargetAtTime(20000 * Math.pow(0.035, Math.min(1, Math.max(0, k))), this.ac.currentTime, 0.2); }
  /** tiny noise click: call often for a fire crackle */
  crackle(l: number) {
    if (!this.ac || this.muted) return; const ac = this.ac, t = ac.currentTime, s = ac.createBufferSource(); s.buffer = this.noise; const f = ac.createBiquadFilter(); f.type = "highpass"; f.frequency.value = 1800 + Math.random() * 2500;
    const g = ac.createGain(); g.gain.setValueAtTime(l * (0.2 + Math.random() * 0.5), t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03 + Math.random() * 0.05); s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 2); s.stop(t + 0.12);
  }
  /** distant crowd scream: gliding sawtooth through vowel-like formants */
  scream(l: number) {
    if (!this.ac || this.muted) return; const ac = this.ac, t = ac.currentTime, d = 0.5 + Math.random() * 0.6, o = ac.createOscillator(); o.type = "sawtooth";
    const f0 = 480 + Math.random() * 380; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (1.35 + Math.random() * 0.3), t + d * 0.6); o.frequency.linearRampToValueAtTime(f0 * 1.1, t + d);
    const b1 = ac.createBiquadFilter(), b2 = ac.createBiquadFilter(); b1.type = b2.type = "bandpass"; b1.frequency.value = 800; b2.frequency.value = 1700; b1.Q.value = b2.Q.value = 4;
    const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.05 * l, t + 0.08); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    o.connect(b1); o.connect(b2); b1.connect(g); b2.connect(g); g.connect(this.master); o.start(t); o.stop(t + d + 0.05);
  }
  /** two-way radio: squelch burst, then a few data beeps */
  radio() {
    if (!this.ac || this.muted) return; const ac = this.ac, t = ac.currentTime, bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1700; bp.Q.value = 1.2;
    const out = ac.createGain(); out.gain.value = 0.6; bp.connect(out); out.connect(this.master);
    const sq = ac.createBufferSource(); sq.buffer = this.noise; const sg = ac.createGain(); sg.gain.setValueAtTime(0.5, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.13); sq.connect(sg); sg.connect(bp); sq.start(t, Math.random() * 2); sq.stop(t + 0.15);
    const n = 3 + Math.floor(Math.random() * 4); let tt = t + 0.18;
    for (let i = 0; i < n; i++) { const o = ac.createOscillator(); o.type = "square"; o.frequency.value = 700 + Math.floor(Math.random() * 5) * 170; const g = ac.createGain(); const len = 0.05 + Math.random() * 0.12; g.gain.setValueAtTime(0.07, tt); g.gain.setValueAtTime(0.0001, tt + len); o.connect(g); g.connect(bp); o.start(tt); o.stop(tt + len + 0.01); tt += len + 0.03 + Math.random() * 0.1; }
    const sq2 = ac.createBufferSource(); sq2.buffer = this.noise; const sg2 = ac.createGain(); sg2.gain.setValueAtTime(0.35, tt); sg2.gain.exponentialRampToValueAtTime(0.001, tt + 0.1); sq2.connect(sg2); sg2.connect(bp); sq2.start(tt, Math.random() * 2); sq2.stop(tt + 0.12);
  }
  /** City Hall public-address: three-note attention chime through a speaker-like band filter */
  pa() {
    if (!this.ac || this.muted) return; const ac = this.ac, t = ac.currentTime, bp = ac.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 1100; bp.Q.value = 0.7; const out = ac.createGain(); out.gain.value = 0.8; bp.connect(out); out.connect(this.master);
    [660, 880, 740].forEach((f, i) => { const o = ac.createOscillator(); o.type = "triangle"; o.frequency.value = f; const g = ac.createGain(), s = t + i * 0.34; g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.09, s + 0.03); g.gain.exponentialRampToValueAtTime(0.001, s + 0.32); o.connect(g); g.connect(bp); o.start(s); o.stop(s + 0.36); });
  }
  setMuted(m: boolean) { this.muted = m; if (this.ac) this.ramp(this.master, m ? 0 : 0.7, 0.05); }
  private burst(level: number, dur: number, f0: number, f1: number, thump: boolean) {
    if (!this.ac || this.muted) return; const ac = this.ac, t = ac.currentTime;
    const s = ac.createBufferSource(); s.buffer = this.noise; s.loop = true; const f = ac.createBiquadFilter(); f.type = "lowpass"; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ac.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(level, t + 0.04); g.gain.exponentialRampToValueAtTime(0.001, t + dur); s.connect(f); f.connect(g); g.connect(this.master); s.start(t, Math.random() * 2); s.stop(t + dur + 0.1);
    if (thump) { const o = ac.createOscillator(); o.type = "sine"; o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(28, t + dur * 0.8); const og = ac.createGain(); og.gain.setValueAtTime(level * 0.9, t); og.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.8); o.connect(og); og.connect(this.master); o.start(t); o.stop(t + dur); }
  }
  crash(l: number) { this.burst(1.6 * l, 2.4, 900, 90, true); }
  thunder(l: number) { this.burst(2.2 * l, 4.5, 500, 60, true); }
}
