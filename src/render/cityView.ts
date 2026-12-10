import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { NEAR_MIN, NEAR_SPAN } from "../config";
import type { Building, CityData } from "../world/cityGen";
import { createBuildingMaterial } from "./materials";
import { U } from "./shared";
import { rng } from "../util";

/** Mutable per-building runtime state shared by all calamities. */
export interface BState {
  damage: number; fire: number;      // fire: 0 none, (0,1] burning, 2 burnt
  collapse: 0 | 1 | 2;               // ok / collapsing / rubble
  ct: number; ctDur: number; mode: "pancake" | "topple"; dirX: number; dirZ: number;
  sx: number; sz: number; vx: number; vz: number; // relative sway displacement (m) and velocity
  shx: number; shz: number; shy: number;
  dynamic: boolean; fy: number; floodDmg: number;
}

interface Ref { mesh: THREE.InstancedMesh; i: number; shape: 0 | 1 | 2 }

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _a = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

function prismGeometry() {
  // triangular prism, base 1x1 (x,z), apex height 1 along z ridge; flat shaded
  const p: number[] = [], n: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => {
    const ab = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), ac = new THREE.Vector3(c[0] - a[0], c[1] - a[1], c[2] - a[2]);
    const nn = ab.cross(ac).normalize();
    p.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) n.push(nn.x, nn.y, nn.z);
  };
  const A = [-0.5, 0, -0.5], B = [0.5, 0, -0.5], C = [0, 1, -0.5], D = [-0.5, 0, 0.5], E = [0.5, 0, 0.5], F = [0, 1, 0.5];
  tri(A, C, F); tri(A, F, D);       // left slope
  tri(B, E, F); tri(B, F, C);       // right slope
  tri(A, B, C); tri(D, F, E);       // gables
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(n, 3));
  return g;
}

export class CityView {
  readonly group = new THREE.Group();
  readonly material = createBuildingMaterial();
  readonly state: BState[] = [];
  private refs: Ref[][] = [];
  private boxMesh!: THREE.InstancedMesh; private prismMesh!: THREE.InstancedMesh; private cylMesh!: THREE.InstancedMesh;
  readonly cylMaterial = createBuildingMaterial(true);
  private attrs: Record<string, THREE.InstancedBufferAttribute[]> = {};
  readonly lampHeads: THREE.InstancedMesh;
  readonly trees: THREE.InstancedMesh;
  readonly lampMat = new THREE.MeshBasicMaterial({ color: 0xffc070 });
  lampPower = 1;

  constructor(readonly city: CityData) {
    // ---- buildings ----
    let nBox = 0, nPrism = 0, nCyl = 0;
    for (const b of city.buildings) for (const p of b.parts) p.shape === 0 ? nBox++ : p.shape === 1 ? nPrism++ : nCyl++;
    const boxG = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    this.boxMesh = new THREE.InstancedMesh(boxG, this.material, nBox);
    this.prismMesh = new THREE.InstancedMesh(prismGeometry(), this.material, Math.max(1, nPrism));
    this.cylMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.5, 0.5, 1, 40, 1).translate(0, 0.5, 0), this.cylMaterial, Math.max(1, nCyl));
    const names = ["aSeed", "aKind", "aDamage", "aFire", "aBaseY"];
    const arrs: Record<string, Float32Array>[] = [{}, {}, {}];
    const meshes = [this.boxMesh, this.prismMesh, this.cylMesh], counts = [nBox, Math.max(1, nPrism), Math.max(1, nCyl)];
    meshes.forEach((m, k) => names.forEach((nm) => { arrs[k][nm] = new Float32Array(counts[k]); }));
    const cur = [0, 0, 0], col = new THREE.Color(), r = rng(77);
    city.buildings.forEach((b) => {
      this.refs[b.id] = [];
      this.state[b.id] = { damage: 0, fire: 0, collapse: 0, ct: 0, ctDur: 4, mode: "pancake", dirX: 1, dirZ: 0, sx: 0, sz: 0, vx: 0, vz: 0, shx: 0, shz: 0, shy: 0, dynamic: false, fy: 1, floodDmg: 0 };
      for (const p of b.parts) {
        const k = p.shape, i = cur[k]++, a = arrs[k];
        a.aSeed[i] = (b.seed * 7.31 + i * 0.137) % 1; a.aKind[i] = p.kind; a.aBaseY[i] = p.oy;
        const tint = p.kind === 7 ? col.set("#56626e").multiplyScalar(0.8 + r() * 0.4) : p.kind === 6 ? col.setScalar(0.55 + r() * 0.3) : p.kind === 5 ? col.setScalar(0.8) : col.setRGB(b.tint[0], b.tint[1], b.tint[2]);
        meshes[k].setColorAt(i, tint);
        this.refs[b.id].push({ mesh: meshes[k], i, shape: p.shape });
      }
    });
    meshes.forEach((m, k) => {
      this.attrs.aSeed ??= [];
      for (const nm of names) { const at = new THREE.InstancedBufferAttribute(arrs[k][nm], 1); if (nm === "aDamage" || nm === "aFire") at.setUsage(THREE.DynamicDrawUsage); m.geometry.setAttribute(nm, at); (this.attrs[nm] ??= [])[k] = at; }
      m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
      this.group.add(m);
    });
    city.buildings.forEach((b) => this.writeMatrices(b));
    this.boxMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.prismMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.cylMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    // ---- trees (trunk + canopy blobs with vertex colours, wind sway) ----
    const trunk = new THREE.CylinderGeometry(0.18, 0.28, 3, 6).translate(0, 1.5, 0);
    const blob = (rad: number, y: number, ox: number, oz: number) => {
      const g = new THREE.IcosahedronGeometry(rad, 1); const pp = g.attributes.position;
      for (let i = 0; i < pp.count; i++) { const f = 0.82 + 0.36 * Math.abs(Math.sin(pp.getX(i) * 7.1 + pp.getY(i) * 5.3 + pp.getZ(i) * 3.7 + ox)); pp.setXYZ(i, pp.getX(i) * f, pp.getY(i) * f * 0.9, pp.getZ(i) * f); }
      g.translate(ox, y, oz); g.computeVertexNormals(); return g;
    };
    const paint = (g: THREE.BufferGeometry, c: THREE.Color) => { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const t = 0.85 + 0.3 * (g.attributes.position.getY(i) % 1); a[i * 3] = c.r * t; a[i * 3 + 1] = c.g * t; a[i * 3 + 2] = c.b * t; } g.setAttribute("color", new THREE.BufferAttribute(a, 3)); return g; };
    const treeG = mergeGeometries([paint(trunk.toNonIndexed(), new THREE.Color("#4a3624")), paint(blob(2.2, 4.6, 0, 0).toNonIndexed(), new THREE.Color("#2f5a1f")), paint(blob(1.6, 6.3, 0.6, 0.3).toNonIndexed(), new THREE.Color("#3b6e25")), paint(blob(1.5, 4.0, -1.2, -0.5).toNonIndexed(), new THREE.Color("#2a5019"))])!;
    const tm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    tm.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.uTime; sh.uniforms.uWind = U.uWind;
      sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uTime, uWind;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
          { vec3 ip = vec3(instanceMatrix[3].xyz); float ph = ip.x * 0.07 + ip.z * 0.05; float amp = (0.04 + 0.5 * uWind) * transformed.y * 0.08;
            transformed.x += sin(uTime * (1.5 + 3.0 * uWind) + ph) * amp * (0.5 + 0.5 * sin(uTime * 0.7 + ph * 3.0)); transformed.z += cos(uTime * (1.2 + 2.5 * uWind) + ph * 1.3) * amp; }`);
    };
    const isPalm = (i: number) => i % 3 === 0;
    const palmIdx: number[] = [], treeIdx: number[] = [];
    city.trees.forEach((_t, i) => (isPalm(i) ? palmIdx : treeIdx).push(i));
    this.trees = new THREE.InstancedMesh(treeG, tm, treeIdx.length);
    treeIdx.forEach((ti, i) => { const t = city.trees[ti]; _p.set(t.x, t.y - 0.2, t.z); _q.setFromAxisAngle(UP, (ti * 2.399) % 6.28); _s.setScalar(t.s); _m.compose(_p, _q, _s); this.trees.setMatrixAt(i, _m); this.trees.setColorAt(i, col.setScalar(0.8 + ((ti * 0.618) % 1) * 0.4).multiply(new THREE.Color().setHSL(0.24 + (((ti * 0.37) % 1) - 0.5) * 0.08, 0.2, 0.62))); });
    this.trees.castShadow = true; this.trees.receiveShadow = true; this.trees.frustumCulled = false;
    // palms: leaning trunk + drooping fronds
    const parts: THREE.BufferGeometry[] = [];
    const seg = (len: number, r0: number, r1: number, tilt: number, yaw: number, y: number, c: THREE.Color) => {
      const g = new THREE.CylinderGeometry(r1, r0, len, 5).translate(0, len / 2, 0); g.rotateZ(tilt); g.rotateY(yaw); g.translate(0, y, 0); return paint(g.toNonIndexed(), c);
    };
    for (let k = 0; k < 3; k++) parts.push(seg(3.2, 0.3 - k * 0.04, 0.26 - k * 0.04, 0.08, 0, k * 3.1, new THREE.Color("#8d6e4c")));
    for (let k = 0; k < 9; k++) {
      const yaw = (k / 9) * Math.PI * 2, g = new THREE.BoxGeometry(0.55, 0.06, 4.4, 1, 1, 4).translate(0, 0, 2.2);
      const pp = g.attributes.position; for (let i = 0; i < pp.count; i++) { const z = pp.getZ(i); pp.setY(i, pp.getY(i) - z * z * 0.09 + (k % 2) * 0.15); pp.setX(i, pp.getX(i) * (1.2 - z * 0.2)); }
      g.rotateX(-0.35); g.rotateY(yaw); g.translate(0, 9.6, 0); g.computeVertexNormals();
      parts.push(paint(g.toNonIndexed(), new THREE.Color(k % 2 ? "#2f9a3d" : "#3aa845")));
    }
    const palmG = mergeGeometries(parts)!;
    const palms = new THREE.InstancedMesh(palmG, tm, Math.max(1, palmIdx.length));
    palmIdx.forEach((ti, i) => { const t = city.trees[ti]; _p.set(t.x, t.y - 0.2, t.z); _q.setFromAxisAngle(UP, (ti * 2.399) % 6.28); _s.setScalar(t.s * 1.5); _m.compose(_p, _q, _s); palms.setMatrixAt(i, _m); palms.setColorAt(i, col.setScalar(0.9 + ((ti * 0.618) % 1) * 0.3)); });
    palms.castShadow = true; palms.receiveShadow = true; palms.frustumCulled = false; this.group.add(palms);
    this.group.add(this.trees);

    // ---- street lamps ----
    const pole = mergeGeometries([new THREE.CylinderGeometry(0.07, 0.11, 7.5, 6).translate(0, 3.75, 0), new THREE.BoxGeometry(2.0, 0.09, 0.09).translate(1.0, 7.4, 0)])!;
    const lampM = new THREE.InstancedMesh(pole, new THREE.MeshStandardMaterial({ color: 0x4a4e52, roughness: 0.6, metalness: 0.6 }), city.lamps.length);
    this.lampHeads = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 0.14, 0.32).translate(1.85, 7.32, 0), this.lampMat, city.lamps.length);
    city.lamps.forEach((l, i) => { _p.set(l.x, l.y, l.z); _q.setFromAxisAngle(UP, l.rot); _s.set(1, 1, 1); _m.compose(_p, _q, _s); lampM.setMatrixAt(i, _m); this.lampHeads.setMatrixAt(i, _m); });
    lampM.castShadow = false; lampM.frustumCulled = false; this.lampHeads.frustumCulled = false;
    this.group.add(lampM, this.lampHeads);

    // ---- bridges ----
    const gs: THREE.BufferGeometry[] = [];
    const bx = (w: number, h: number, d: number, x: number, y: number, z: number) => gs.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed());
    for (const br of city.bridges) {
      const len = br.b - br.a, mid = (br.a + br.b) / 2, W = br.hw * 2;
      const along = br.axis === "x"; // road runs along z when axis is x
      const put = (l: number, w: number, h: number, off: number, y: number, t: number) => along ? bx(w, h, l, br.pos + off, y, t) : bx(l, h, w, t, y, br.pos + off);
      // small stone arch bridge: slim deck, parapets with capstones, a shallow arch under it, piers at both abutments
      put(len, W, 0.7, 0, br.deck - 0.35, mid);
      put(len, 0.5, 1.1, -br.hw + 0.25, br.deck + 0.55, mid); put(len, 0.5, 1.1, br.hw - 0.25, br.deck + 0.55, mid);
      put(len, 0.8, 0.25, -br.hw + 0.25, br.deck + 1.2, mid); put(len, 0.8, 0.25, br.hw - 0.25, br.deck + 1.2, mid);
      const spans = Math.max(1, Math.round(len / 14)), sl = len / spans;
      for (let k = 0; k < spans; k++) { const t = br.a + sl * (k + 0.5); put(sl - 2.4, W * 0.92, 1.6, 0, br.deck - 1.5, t); put(sl - 6, W * 0.92, 1.0, 0, br.deck - 2.3, t); }
      for (let k = 0; k <= spans; k++) { const t = br.a + sl * k; put(1.8, W * 0.96, br.deck + 4, 0, (br.deck - 0.7 - 4) / 2, t); }
    }
    if (gs.length) { const bm = new THREE.Mesh(mergeGeometries(gs)!, new THREE.MeshStandardMaterial({ color: 0x8a8a86, roughness: 0.85 })); bm.castShadow = bm.receiveShadow = true; this.group.add(bm); }
    void NEAR_MIN; void NEAR_SPAN;
  }

  setNight(n: number) { this.lampMat.color.setRGB(1.0, 0.72, 0.4).multiplyScalar(0.05 + n * 6 * this.lampPower); }

  /** write one attribute value on every part of a building */
  setAttr(id: number, name: "aDamage" | "aFire", v: number) {
    for (const rf of this.refs[id]) { const k = rf.shape; const at = this.attrs[name][k]; (at.array as Float32Array)[rf.i] = v; at.needsUpdate = true; }
  }

  /** recompute instance matrices for one building from its runtime state */
  writeMatrices(b: Building) {
    const s = this.state[b.id];
    const H = Math.max(b.h, 8);
    _e.set(s.sz / H, 0, -s.sx / H, "XYZ"); _q.setFromEuler(_e);
    let ox = 0, oz = 0;
    if (s.collapse === 1 && s.mode === "topple") {
      const ang = s.ct * s.ct * 1.35; _a.set(s.dirZ, 0, -s.dirX).normalize(); _q2.setFromAxisAngle(_a, ang); _q.premultiply(_q2);
      ox = s.dirX * (1 - Math.cos(ang)) * Math.min(b.w, b.d) * 0.5; oz = s.dirZ * (1 - Math.cos(ang)) * Math.min(b.w, b.d) * 0.5;
    }
    const fy = s.fy;
    b.parts.forEach((p, k) => {
      const ref = this.refs[b.id][k];
      _a.set(p.ox, p.oy * fy, p.oz).applyQuaternion(_q);
      _p.set(b.x + _a.x + s.shx + ox, b.y0 + _a.y + s.shy, b.z + _a.z + s.shz + oz);
      _q2.setFromAxisAngle(UP, p.rot).premultiply(_q);
      const sp = s.collapse === 2 ? 1.0 : 1.0;
      _s.set(p.sx * sp, p.sy * fy, p.sz * sp);
      _m.compose(_p, _q2, _s); ref.mesh.setMatrixAt(ref.i, _m);
    });
    this.boxMesh.instanceMatrix.needsUpdate = true; this.prismMesh.instanceMatrix.needsUpdate = true; this.cylMesh.instanceMatrix.needsUpdate = true;
  }

  /** turn a collapsed building into low rubble (kind 4) */
  makeRubble(b: Building) {
    const s = this.state[b.id]; s.collapse = 2; s.fy = Math.max(0.05, 4.5 / Math.max(b.h, 10)); s.sx = s.sz = s.vx = s.vz = 0; s.dynamic = false;
    const ak = this.attrs.aKind;
    for (const rf of this.refs[b.id]) { (ak[rf.shape].array as Float32Array)[rf.i] = 4; ak[rf.shape].needsUpdate = true; }
    b.parts.forEach((p, k) => { void p; void k; });
    this.writeMatrices(b);
  }

  resetAll() {
    for (const b of this.city.buildings) {
      const s = this.state[b.id]; Object.assign(s, { damage: 0, fire: 0, collapse: 0, ct: 0, sx: 0, sz: 0, vx: 0, vz: 0, shx: 0, shz: 0, shy: 0, dynamic: false, fy: 1, floodDmg: 0 });
      b.parts.forEach((p, k) => { const rf = this.refs[b.id][k]; (this.attrs.aKind[rf.shape].array as Float32Array)[rf.i] = p.kind; });
      this.setAttr(b.id, "aDamage", 0); this.setAttr(b.id, "aFire", 0); this.writeMatrices(b);
    }
    this.attrs.aKind.forEach((a) => (a.needsUpdate = true));
  }
}
