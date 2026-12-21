// Ground surface: clipmap geometry and the layered ground material.
import * as THREE from 'three/webgpu';
import {
  abs, clamp, dot, exp2, float, If, log2, max, mix, normalize, pow, saturate, smoothstep, texture, varying, vec2, vec3, vec4, Fn, type N,
} from '../gfx/tsl';
import { surfaceMaterial, shadowMaterial } from '../gfx/gbuffer';
import type { Shadows } from '../gfx/shadows';
import { noiseLod, noiseTex } from '../gfx/noisetex';
import { Clipmap } from './clipmap';
import type { Ground } from './ground';
import { TREE } from './layout';
import { TILE, type LayerName } from './materials';
import { addSlope, Surfaces, type Sampled } from './surfaces';
import type { Prints } from './prints';

/** What the sea has done to the sand: (wetness, standing film of water, foam left behind). */
export type WetFn = (xz: N, y: N) => { wet: N; film: N; foam: N };

export class Terrain {
  readonly clip: Clipmap;

  constructor(private readonly ground: Ground, private readonly surf: Surfaces, shadows: Shadows, opaque: THREE.Scene, wet: WetFn, private readonly prints: Prints,
    opt: { grid: number; levels: number; cell: number }) {
    this.clip = new Clipmap(opt.grid, opt.levels, opt.cell);
    const xz = this.clip.xz;
    const y0 = ground.heightAt(xz);
    const lift = this.displacement(xz, y0);
    const position = vec3(xz.x, y0.add(lift), xz.y).toVar();
    const wp = varying(vec3(xz.x, y0, xz.y)) as N;

    const mat = surfaceMaterial({ name: 'terrain', position, surface: () => this.surface(wp, wet) });
    for (const m of this.clip.meshes(mat)) opaque.add(m);
    const sm = shadowMaterial('terrain', shadows.clip.mul(vec4(position, 1)), THREE.DoubleSide);
    for (const m of this.clip.meshes(sm)) shadows.scene.add(m);
  }

  /** How much of each material covers a point. The masks are frayed with noise so no border is smooth. */
  private weights(xz: N, y: N, vertex: boolean): { layer: LayerName; w: N; scale?: number }[] {
    const q = this.ground.mapUv(xz);
    const read = (t: THREE.Texture) => (vertex ? texture(t, q).level(0) : texture(t, q)).toVar();
    const a = read(this.ground.maskA), b = read(this.ground.maskB);
    const n = (vertex ? noiseLod(xz.div(1.7), float(1)) : noiseTex(xz.div(1.7))).toVar();
    const fray = (m: N, k = 0.55) => smoothstep(0.5 - 0.2, 0.5 + 0.2, m.add(n.x.sub(0.5).mul(k)));
    const far = this.ground.farness(xz);
    const deep = smoothstep(-0.16, -0.55, y.add(n.y.sub(0.5).mul(0.25))).toVar();
    const shingle = fray(a.z, 0.9).mul(far.oneMinus()).toVar();
    const sand = max(fray(a.x), deep).toVar();
    const scarp = smoothstep(0.3, 0.62, b.z.add(n.x.sub(0.5).mul(0.7))).mul(deep.oneMinus()).mul(0.95).toVar();
    const track = a.y.toVar();
    sand.mulAssign(scarp.oneMinus());
    const land = sand.oneMinus().toVar();
    // Fallen leaves under the tree, thickest near the trunk and blown into hollows.
    const td = xz.sub(vec2(TREE.x - 1.6, TREE.z)).length();
    const litter = smoothstep(5.6, 1.2, td.add(n.y.sub(0.5).mul(4))).mul(smoothstep(0.42, 0.6, n.x)).mul(0.9).mul(smoothstep(0.55, 0.8, y)).toVar();
    const k = shingle.oneMinus();
    return [
      { layer: 'sand', w: sand.mul(deep.oneMinus()).mul(k).mul(litter.oneMinus()) },
      { layer: 'seabed', w: sand.mul(deep).mul(k) },
      { layer: 'pebble', w: shingle },
      { layer: 'turf', w: land.mul(scarp.oneMinus()).mul(track.oneMinus()).mul(k).mul(litter.oneMinus()) },
      { layer: 'soil', w: land.mul(max(scarp, track)).mul(k).mul(litter.oneMinus()) },
      { layer: 'litter', w: litter.mul(k) },
    ];
  }

  /** Real relief for the grid near the camera; finer detail is left to the normal map. */
  private displacement(xz: N, y: N): N {
    return Fn(() => {
      const sum = float(0).toVar(), tot = float(1e-3).toVar();
      If(this.clip.cell.lessThan(0.45), () => {
        for (const { layer, w } of this.weights(xz, y, true)) {
          If(w.greaterThan(0.02), () => {
            const lod = max(log2(this.clip.cell.mul(1.4 * this.surf.mats.size / TILE[layer].size)), 0);
            const s = this.surf.sample(layer, xz, { lod });
            const k = w.mul(exp2(s.h.mul(6))).toVar();
            sum.addAssign(s.h.sub(0.5).mul(TILE[layer].amp).mul(k));
            tot.addAssign(k);
          });
        }
      });
      return sum.div(tot).mul(smoothstep(0.45, 0.2, this.clip.cell));
    })();
  }

  private surface(wp: N, wetFn: WetFn) {
      const xz = wp.xz.toVar(), y = wp.y.toVar();
      const g = Surfaces.gradients(xz);
      const n0 = this.ground.normal(xz).toVar();
      const side = vec2(dot(xz, vec2(-0.25, 0.97)), y.mul(1.0)).toVar(), gs = Surfaces.gradients(side);
      const alb = vec3(0).toVar(), slope = vec2(0).toVar(), rough = float(0).toVar(), ao = float(0).toVar(), tot = float(1e-4).toVar(), hh = float(0).toVar();
      const macro = noiseTex(xz.div(7.3)).toVar(), macro2 = noiseTex(xz.div(23)).toVar();
      const put = (s: Sampled, k: N, tint: N) => {
        alb.addAssign(s.albedo.mul(tint).mul(k));
        slope.addAssign(s.slope.mul(k));
        rough.addAssign(s.rough.mul(k));
        ao.addAssign(s.ao.mul(k));
        hh.addAssign(s.h.mul(k));
        tot.addAssign(k);
      };
      const sandiness = float(0).toVar();
      for (const { layer, w } of this.weights(xz, y, false)) {
        const ww = w.toVar();
        If(ww.greaterThan(0.004), () => {
          const s = this.surf.sample(layer, xz, g);
          if (layer === 'soil') {
            const f = this.surf.sample('soil', side, gs, 0.8), k = smoothstep(0.88, 0.66, n0.y).toVar();
            s.albedo = mix(s.albedo, f.albedo, k); s.slope = mix(s.slope, vec2(n0.z.negate(), n0.x).normalize().mul(f.slope.x).sub(n0.xz.normalize().mul(f.slope.y)).mul(1.6), k); s.ao = mix(s.ao, f.ao, k); s.h = mix(s.h, f.h, k);
          }
          const k = ww.mul(exp2(s.h.mul(9))).toVar();
          let tint: N = float(1);
          if (layer === 'turf') tint = mix(vec3(0.86, 0.95, 0.8), vec3(1.25, 1.12, 0.82), macro.x);
          if (layer === 'sand') tint = mix(vec3(0.9, 0.885, 0.87), vec3(1.06, 1.04, 1.0), macro.y);
          put(s, k, tint);
          if (layer === 'sand' || layer === 'seabed') sandiness.addAssign(k);
        });
      }
      alb.divAssign(tot); slope.divAssign(tot); rough.divAssign(tot); ao.divAssign(tot); hh.divAssign(tot); sandiness.divAssign(tot);
      alb.mulAssign(macro2.x.mul(0.36).add(0.82));

      // Strand line: a dark lace of broken weed on the sand.
      const st = texture(this.ground.maskA, this.ground.mapUv(xz)).w;
      const crumbs = noiseTex(xz.mul(3.7)).z.mul(0.55).add(noiseTex(xz.mul(11.3)).z.mul(0.45));
      const bits = smoothstep(0.7, 0.86, crumbs.add(st.mul(0.36)).sub(0.1)).mul(smoothstep(0.1, 0.6, st)).toVar();
      alb.assign(mix(alb, vec3(0.085, 0.062, 0.036).mul(noiseTex(xz.mul(7)).x.add(0.6)), bits.mul(0.75)));

      // Footprints: pressed relief, a little darker inside where damp sand shows.
      const loose = max(sandiness, texture(this.ground.maskA, this.ground.mapUv(xz)).y.mul(0.6)).toVar();
      slope.addAssign(this.prints.slope(xz).mul(loose));
      const pit = saturate(this.prints.depth(xz).mul(-40)).mul(loose).toVar();
      alb.mulAssign(pit.mul(-0.2).add(1));
      ao.mulAssign(pit.mul(-0.4).add(1));

      // Water fills the pores: darker, more saturated, smoother. A standing film turns it into a mirror.
      const w = wetFn(xz, y);
      const wet = saturate(w.wet).toVar(), film = saturate(w.film).toVar();
      const porous = mix(float(0.62), float(0.5), sandiness);
      alb.assign(pow(max(alb, 1e-4), vec3(mix(float(1), float(1.22), wet))).mul(mix(float(1), porous.mul(1.35), wet)));
      const wr = mix(float(0.42), float(0.075), film);
      rough.assign(mix(rough, wr, wet.mul(0.92)));
      slope.mulAssign(mix(float(1), mix(float(0.6), float(0.1), film), wet));
      ao.assign(mix(ao, float(1), film.mul(0.8)));
      // Bubbles the last wave left behind.
      alb.assign(mix(alb, vec3(0.78, 0.79, 0.78), w.foam));
      rough.assign(mix(rough, float(0.6), w.foam));

      const far = this.ground.farness(xz).toVar();
      const rug = vec2(0).toVar();
      If(far.greaterThan(0.01), () => {
        const g0 = (s: number, amp: number): N => {
          const q = xz.div(s), e = 0.006;
          const c = noiseTex(q).z, dx = noiseTex(q.add(vec2(e, 0))).z, dz = noiseTex(q.add(vec2(0, e))).z;
          return vec2(c.sub(dx), c.sub(dz)).mul(amp / (e * s));
        };
        rug.assign(g0(71, 2.6).add(g0(19, 0.7)).add(g0(5.3, 0.16)));
      });
      // Distant heath: scrub in dark clumps, dry grass between.
      const scrub = noiseTex(xz.div(61)).x.mul(0.6).add(noiseTex(xz.div(17)).y.mul(0.4)).toVar();
      const heath = mix(vec3(0.115, 0.108, 0.045), vec3(0.036, 0.048, 0.02), smoothstep(0.42, 0.58, scrub));
      const cliffy = smoothstep(0.9, 0.74, n0.y.add(noiseTex(xz.div(31)).z.sub(0.5).mul(0.3)));
      const strata = noiseTex(vec2(y.div(3.1).add(noiseTex(xz.div(40)).x.mul(2)), xz.x.add(xz.y).div(60))).z;
      const farAlb = mix(heath, vec3(0.215, 0.19, 0.155).mul(noiseTex(xz.div(9)).z.mul(0.7).add(strata.mul(0.6)).add(0.12)), cliffy);
      alb.assign(mix(alb, farAlb, far.mul(smoothstep(0.2, 1.4, y))));
      rough.assign(mix(rough, float(0.95), far));

      return { albedo: alb, ao, normal: addSlope(n0, mix(slope, rug, far)), rough: clamp(rough, 0.05, 1), f0: float(0.035) };
  }
}
void abs; void normalize;
