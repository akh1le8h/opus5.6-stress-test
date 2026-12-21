// Draws one of the couple: skinned clothes and skin, with the weave of each cloth made in the shader.
import * as THREE from 'three/webgpu';
import { abs, atan, attribute, cos, float, floor, Fn, fract, If, int, ivec2, length, max, mix, normalize, select, sin, smoothstep, step, textureLoad, varyingProperty, vec2, vec3, vec4, type N } from '../gfx/tsl';
import { shadowMaterial, surfaceMaterial, type Surface } from '../gfx/gbuffer';
import { noiseTex } from '../gfx/noisetex';
import type { Shadows } from '../gfx/shadows';
import { bumpUv } from '../world/tree';
import { furMesh } from './fur';
import { Human } from './human';
import { T, type FurMesh, type PeopleMesh, type Who } from './peoplegen';

/** Relief of a fisherman's gansey: twisted cables between ladders, moss stitch in the gaps. Metres across and up. */
const gansey = (u: N, v: N, P: number): N => {
  const x = fract(u.div(P)).sub(0.5).mul(P), t = v.mul(6.2832 / 0.05), a = sin(t).mul(0.0052), o = cos(t).mul(0.5).add(0.5);
  const s1 = smoothstep(0.0066, 0.001, abs(x.sub(a))), s2 = smoothstep(0.0066, 0.001, abs(x.add(a)));
  const rope = max(s1.mul(mix(float(0.68), float(1), o)), s2.mul(mix(float(1), float(0.68), o)));
  const rail = smoothstep(0.0028, 0.0008, abs(abs(x).sub(0.0135))).mul(0.7);
  const moss = sin(u.mul(6.2832 / 0.0064)).mul(sin(v.mul(6.2832 / 0.0078))).mul(0.25).add(0.3).mul(smoothstep(0.0165, 0.0185, abs(x)));
  return max(max(rope, rail), moss);
};
const ribs = (u: N): N => sin(u.mul(6.2832 / 0.0078)).mul(0.5).add(0.5);

function look(p: N, n: N, loc: N, col: N, ao: N, soil: N): Surface {
  const kind = floor(col.w.add(0.5)).toVar(), is = (k: number) => kind.equal(k);
  const alb = col.xyz.toVar(), rough = float(0.8).toVar(), f0 = float(0.035).toVar(), occ = ao.toVar(), trans = float(0).toVar(), nn = n.toVar();
  const m = noiseTex(loc.xy.mul(3.1).add(loc.z.mul(2.3))).toVar(), f = noiseTex(loc.xy.mul(23).add(loc.z.mul(17))).toVar();
  // Around the limb or trunk, unrolled to metres.
  const ang = atan(loc.z, loc.x).toVar(), wide = step(0.085, length(loc.xz)).toVar();
  If(is(T.skin), () => {
    alb.mulAssign(f.x.mul(0.16).add(0.92)).mulAssign(m.x.mul(0.14).add(0.93));
    nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.13))));
    rough.assign(mix(float(0.46), float(0.62), f.x)); f0.assign(0.028); trans.assign(1.1);
  });
  If(is(T.face), () => {
    // Weathered skin: lines across the brow, crow's feet from the corners of the eyes, fine creases on the cheeks.
    const side = abs(loc.z).toVar(), w1 = noiseTex(loc.zy.mul(vec2(9, 17))).x.sub(0.5);
    const brow = sin(loc.y.add(w1.mul(0.006)).mul(6.2832 / 0.0088)).mul(smoothstep(0.036, 0.044, loc.y)).mul(smoothstep(0.076, 0.064, loc.y)).mul(smoothstep(0.045, 0.065, loc.x)).mul(smoothstep(0.052, 0.03, side));
    const eye = vec2(side.sub(0.044), loc.y.sub(0.001)).toVar(), r = length(eye).toVar(), feet = sin(atan(eye.y, eye.x).mul(8.5).add(w1.mul(5))).mul(smoothstep(0.003, 0.008, r)).mul(smoothstep(0.03, 0.014, r)).mul(step(0, eye.x)).mul(smoothstep(0.02, 0.045, loc.x));
    const crease = noiseTex(vec2(loc.y.mul(5), side.mul(26).add(loc.x.mul(8)))).x.sub(0.5);
    alb.mulAssign(f.x.mul(0.2).add(0.9)).mulAssign(m.x.mul(0.18).add(0.91)).mulAssign(float(1).sub(max(brow.negate(), 0).mul(0.14))).mulAssign(float(1).sub(max(feet.negate(), 0).mul(0.16)));
    alb.assign(mix(alb, alb.mul(vec3(1.02, 0.72, 0.66)), smoothstep(0.5, 0.75, m.y).mul(0.4)));
    nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.17)).add(vec3(0, brow.mul(0.2).add(crease.mul(0.16)), 0)).add(vec3(0, feet.mul(0.17), 0))));
    rough.assign(mix(float(0.44), float(0.64), f.x)); f0.assign(0.028); trans.assign(1.1);
  });
  If(is(T.knit).or(is(T.rib)), () => {
    const R = mix(float(0.052), float(0.1547), wide).toVar(), u = ang.mul(R).toVar(), v = loc.y.toVar(), rib = is(T.rib), e = 0.0009;
    const H = (du: number, dv: number): N => select(rib, ribs(u.add(du)), gansey(u.add(du), v.add(dv), 0.054));
    const h = H(0, 0).toVar(), slope = vec2(H(-e, 0).sub(H(e, 0)), H(0, -e).sub(H(0, e))).mul(select(rib, float(0.42), float(0.5)));
    nn.assign(bumpUv(n, p, vec2(u, v), slope));
    // Single stitches, only near enough to see.
    const st = sin(v.add(abs(fract(u.div(0.0058)).sub(0.5)).mul(0.007)).mul(6.2832 / 0.0056)).mul(0.5).add(0.5);
    alb.mulAssign(h.mul(0.5).add(0.62)).mulAssign(st.mul(0.2).add(0.9)).mulAssign(m.x.mul(0.3).add(0.85)); occ.mulAssign(h.mul(0.38).add(0.62));
    rough.assign(1); f0.assign(0.025); trans.assign(1.06);
  });
  If(is(T.canvas).or(is(T.linen)), () => {
    const w = loc.xy.mul(520), weave = sin(w.x.mul(3.1416)).mul(sin(w.y.mul(3.1416))), thin = is(T.linen);
    alb.mulAssign(weave.mul(0.08).add(0.96)).mulAssign(m.x.mul(0.24).add(0.88)).mulAssign(noiseTex(vec2(loc.x.mul(1.1), loc.y.mul(21))).x.mul(0.18).add(0.91));
    alb.mulAssign(mix(vec3(1), vec3(0.72, 0.62, 0.5), smoothstep(0.55, 0.8, m.y).mul(0.35)));
    nn.assign(normalize(n.add(vec3(m.y, m.z, m.x).sub(0.5).mul(0.2)).add(f.xyz.sub(0.5).mul(0.12)))); rough.assign(0.93); f0.assign(0.03); trans.assign(select(thin, float(1.28), float(1.05)));
  });
  If(is(T.print), () => {
    const q = vec2(ang.mul(0.09), loc.y).div(0.0165).toVar(), row = floor(q.y), c = fract(vec2(q.x.add(row.mod(2).mul(0.5)), q.y)).sub(0.5), dot0 = smoothstep(0.2, 0.15, length(c));
    alb.assign(mix(alb, vec3(0.62, 0.55, 0.43), dot0.mul(0.85)).mul(m.x.mul(0.2).add(0.9)));
    nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.14)))); rough.assign(0.88); trans.assign(1.16);
  });
  If(is(T.rubber), () => { const dusty = smoothstep(0.35, 0.75, m.x.add(soil.mul(0.4))); alb.assign(mix(alb, vec3(0.16, 0.13, 0.09), dusty.mul(0.28))); rough.assign(mix(float(0.34), float(0.75), dusty)); f0.assign(0.045); nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.07)))); });
  If(is(T.leather), () => { alb.mulAssign(f.x.mul(0.5).add(0.75)); rough.assign(mix(float(0.36), float(0.6), m.x)); f0.assign(0.045); nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.12)))); });
  If(is(T.felt), () => { alb.mulAssign(f.x.mul(0.5).add(0.76)); rough.assign(1); f0.assign(0.025); trans.assign(1.05); nn.assign(normalize(n.add(f.xyz.sub(0.5).mul(0.22)))); });
  If(is(T.eye), () => { rough.assign(0.06); f0.assign(0.03); });
  return { albedo: max(alb, 0.003), normal: nn, rough, ao: occ, trans, f0 };
}

export class Person {
  readonly human: Human;
  private readonly tex: THREE.DataTexture;
  private readonly data: Float32Array;
  private readonly parts: THREE.Mesh[] = [];
  private started = false;

  constructor(readonly who: Who, d: { body: PeopleMesh; fur: FurMesh }, scene: THREE.Scene, shadows: Shadows, shells: number) {
    this.human = new Human(who);
    const B = this.human.sk.size;
    this.data = new Float32Array(B * 3 * 4 * 2);
    this.tex = new THREE.DataTexture(this.data as Float32Array<ArrayBuffer>, B * 3, 2, THREE.RGBAFormat, THREE.FloatType);
    this.tex.name = `${who}.bones`;
    const g = new THREE.BufferGeometry(), a = (k: string, v: Float32Array, n: number) => g.setAttribute(k, new THREE.BufferAttribute(v as Float32Array<ArrayBuffer>, n)), b = d.body;
    a('position', b.pos, 3); a('normal', b.nor, 3); a('loc', b.loc, 3); a('col', b.col, 4); a('ao', b.ao, 1); a('bone', b.bone, 4); a('wgt', b.wgt, 4);
    g.setIndex(new THREE.BufferAttribute(b.idx, 1));
    const v = (k: string, t: string) => varyingProperty(t, `${who}_${k}`), vP = v('p', 'vec3'), vN = v('n', 'vec3'), vL = v('l', 'vec3'), vC = v('c', 'vec4'), vA = v('a', 'float');
    const row = (bone: N, r: number, old: number): N => textureLoad(this.tex, ivec2(int(bone).mul(3).add(r), int(old)));
    const blend = (old: number): N[] => { const k = attribute('bone', 'vec4'), w = attribute('wgt', 'vec4'); return [0, 1, 2].map((r) => row(k.x, r, old).mul(w.x).add(row(k.y, r, old).mul(w.y)).add(row(k.z, r, old).mul(w.z)).add(row(k.w, r, old).mul(w.w)).toVar()); };
    const xf = (m: N[], p: N, w: number): N => { const q = vec4(p, w); return vec3(m[0].dot(q), m[1].dot(q), m[2].dot(q)); };
    const place = (full: boolean) => {
      const p = attribute('position', 'vec3'), m = blend(0), w = xf(m, p, 1).toVar();
      if (!full) return { position: w, prev: w };
      vP.assign(w); vN.assign(xf(m, attribute('normal', 'vec3'), 0)); vL.assign(attribute('loc', 'vec3')); vC.assign(attribute('col', 'vec4')); vA.assign(attribute('ao', 'float'));
      return { position: w, prev: xf(blend(1), p, 1) };
    };
    const mesh = new THREE.Mesh(g, surfaceMaterial({ name: who, vertex: () => place(true), surface: () => look(vP, normalize(vN), vL, vC, vA, float(0)) }));
    const sm = new THREE.Mesh(g, shadowMaterial(who, Fn(() => shadows.clip.mul(vec4(place(false).position, 1)))(), THREE.DoubleSide));
    for (const o of [mesh, sm]) o.frustumCulled = false;
    sm.userData.cascades = [0, 1, 2]; sm.userData.lamp = true;
    scene.add(mesh); shadows.scene.add(sm);
    // Beard and hair ride on the head.
    const head = this.human.sk.index.get('head')!, M = (old: number): N[] => [0, 1, 2].map((r) => row(float(head), r, old).toVar());
    const fur = furMesh(`${who}hair`, d.fur, { place: (hair, old) => xf(M(old ? 1 : 0), attribute('position', 'vec3').add(hair), 1), turn: (n) => xf(M(0), n, 0), spacing: who === 'him' ? 0.0012 : 0.0009, shells, lean: 1.9 }, scene, shadows);
    this.parts.push(mesh, fur);
  }

  set visible(on: boolean) { this.human.pose.visible = on; }
  get visible() { return this.human.pose.visible; }

  /** Uploads the pose; call after `human.solve()`. `cut` forgets the last one, after a jump. */
  commit(cut = false) {
    const { data } = this, half = data.length / 2, { pose, sk } = this.human;
    data.copyWithin(half, 0, half);
    for (let k = 0; k < sk.size; k++) {
      const o = k * 12, e = pose.world[k].elements, r = sk.rest[k];
      for (let a = 0; a < 3; a++) { data[o + a * 4] = e[a]; data[o + a * 4 + 1] = e[4 + a]; data[o + a * 4 + 2] = e[8 + a]; data[o + a * 4 + 3] = pose.visible ? e[12 + a] - (e[a] * r.x + e[4 + a] * r.y + e[8 + a] * r.z) : -90; }
    }
    if (!this.started || cut) data.copyWithin(half, 0, half);
    this.started = true;
    this.tex.needsUpdate = true;
  }
}
