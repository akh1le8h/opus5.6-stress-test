// Dynamic diffuse global illumination (Majercik et al. 2019) for the hut and its porch. A lattice of
// probes traces rays through the voxel grid every frame; each hit is lit by sun, sky, lamps and last frame's
// probes, so light bounces as often as it likes. Distances kept per probe stop light leaking through walls.
import * as THREE from 'three/webgpu';
import {
  abs, clamp, cos, dot, float, floor, Fn, fract, If, int, ivec2, length, Loop, max, mix, normalize, pow, saturate, select, sin, sqrt, texture, textureLoad,
  uniform, uv, vec2, vec3, vec4, type N,
} from './tsl';
import { makeRT, Pass, PingPong, type Renderer } from './pass';
import { U } from './frame';
import { octDecode, octEncode } from './octa';
import type { Shadows } from './shadows';
import type { Voxels } from './voxels';
import type { Lamps } from './lamps';
import type { EnvMap } from '../sky/envmap';

const IN = 6, DN = 8;

export class Probes {
  private readonly rays: ReturnType<typeof makeRT>;
  private readonly irr: PingPong;
  private readonly dst: PingPong;
  private readonly tIrr: N;
  private readonly tDst: N;
  private readonly rot = uniform(new THREE.Matrix3()) as N;
  private readonly keep = uniform(0) as N;
  private readonly pRays: Pass;
  private readonly pIrr: Pass;
  private readonly pDst: Pass;
  private readonly o: THREE.Vector3;
  private age = 0;

  constructor(readonly vox: Voxels, lamps: Lamps, shadows: Shadows, env: EnvMap, private readonly dim: [number, number, number], private readonly gap: number, R: number,
    /** 1 inside the room; light is not shared through its walls. `open` is 1 around the doorway, where it may be. */ private readonly room?: { within: (p: N) => N; open: (p: N) => N }) {
    const [PX, PY, PZ] = dim, cols = PX * PY, count = cols * PZ, b = vox.box;
    this.o = new THREE.Vector3(b.x0 + (b.nx * b.s - (PX - 1) * gap) / 2, b.y0 + (b.ny * b.s - (PY - 1) * gap) / 2, b.z0 + (b.nz * b.s - (PZ - 1) * gap) / 2);
    this.rays = makeRT(R, count, { filter: 'nearest', name: 'probe.rays' });
    this.irr = PingPong.make(cols * (IN + 2), PZ * (IN + 2), { name: 'probe.irr' });
    this.dst = PingPong.make(cols * (DN + 2), PZ * (DN + 2), { name: 'probe.dist' });
    this.tIrr = texture(this.irr.read.texture);
    this.tDst = texture(this.dst.read.texture);

    const dirOf = (i: N): N => {
      const f = float(i), c = float(1).sub(f.mul(2).add(1).div(R)), s = sqrt(max(float(1).sub(c.mul(c)), 0)), a = fract(f.mul(0.6180339887)).mul(6.2831853);
      return this.rot.mul(vec3(cos(a).mul(s), c, sin(a).mul(s)));
    };
    const place = (id: N): N => {
      const x = id.mod(PX), y = floor(id.div(PX)).mod(PY), z = floor(id.div(cols));
      return vec3(x, y, z).mul(gap).add(vec3(this.o.x, this.o.y, this.o.z));
    };

    this.pRays = new Pass('probe.rays', Fn(() => {
      const px = ivec2(uv().mul(vec2(R, count))).toVar(), d = normalize(dirOf(px.x)).toVar(), p = place(float(px.y)).toVar();
      const h = vox.trace(p, d, 72), out = vec4(0).toVar();
      If(h.hit.greaterThan(0.5), () => {
        const q = p.add(d.mul(h.t)).add(h.n.mul(0.05)).toVar(), nl = saturate(dot(h.n, U.lightDir)).toVar();
        const sun = float(0).toVar();
        If(nl.greaterThan(0), () => { sun.assign(shadows.hard(q.add(h.n.mul(0.05)), float(0.5)).mul(nl).mul(1 / Math.PI)); });
        const l = U.lightColor.mul(sun).add(this.at(q, h.n, d.negate())).add(lamps.irradiance(q, h.n, 40)).toVar();
        // Starting inside something solid: tell the probe it is buried.
        const buried = h.t.lessThan(0.02);
        out.assign(vec4(select(buried, vec3(0), h.albedo.mul(0.94).mul(l)), select(buried, float(0.001), h.t)));
      }).Else(() => {
        const ground = vec3(0.46, 0.4, 0.31).mul(U.lightColor.mul(max(U.lightDir.y, 0)).mul(1 / Math.PI).add(env.diffuse(vec3(0, 1, 0)).mul(0.9)));
        out.assign(vec4(mix(ground, env.mirror(normalize(vec3(d.x, max(d.y, 0.02), d.z)), float(4.5)), saturate(d.y.mul(18).add(0.4))), float(gap * 2.2)));
      });
      return vec4(out.xyz.min(60), out.w);
    })());

    /** Texel -> (probe index, direction it stands for); border texels repeat their wrapped neighbour. */
    const texel = (n: number) => {
      const px = floor(uv().mul(vec2(cols * (n + 2), PZ * (n + 2)))).toVar(), t = floor(px.div(n + 2)).toVar(), l = px.sub(t.mul(n + 2)).sub(1).toVar();
      const ox = l.x.lessThan(0).or(l.x.greaterThan(n - 1)), oy = l.y.lessThan(0).or(l.y.greaterThan(n - 1));
      const c = clamp(l, 0, n - 1);
      const w = vec2(select(oy, float(n - 1).sub(c.x), c.x), select(ox, float(n - 1).sub(c.y), c.y));
      return { id: t.x.add(t.y.mul(cols)), dir: octDecode(w.add(0.5).div(n)), px };
    };
    const blend = (n: number, dist: boolean) => Fn(() => {
      const t = texel(n), id = int(t.id).toVar(), dir = t.dir.toVar(), s = vec3(0).toVar(), w = float(0).toVar(), near = float(0).toVar();
      Loop({ start: int(0), end: int(R), type: 'int', condition: '<', name: 'pr' }, ({ pr }: N) => {
        const v = textureLoad(this.rays.texture, ivec2(pr, id)).toVar(), c = max(dot(dir, normalize(dirOf(pr))), 0).toVar();
        const k = (dist ? pow(c, 42) : c).toVar();
        const far = v.w.min(gap * 2.2);
        s.addAssign((dist ? vec3(far, far.mul(far), 0) : v.xyz).mul(k)); w.addAssign(k);
        near.addAssign(select(v.w.lessThan(0.1), float(1 / R), float(0)));
      });
      const now = s.div(max(w, 1e-4)).toVar();
      // Third channel: share of rays that hit something at once. Such probes sit in a wall and are ignored.
      if (dist) now.z.assign(near);
      const old = textureLoad(dist ? this.tDst : this.tIrr, ivec2(t.px)).xyz;
      return vec4(mix(now, old, dist ? this.keep.mul(1.015).min(0.985) : this.keep), 1);
    })();
    this.pIrr = new Pass('probe.irr', blend(IN, false));
    this.pDst = new Pass('probe.dist', blend(DN, true));
  }

  /** Mean light arriving at a surface point with normal `n` seen from direction `v`. */
  at(p: N, n: N, v: N): N {
    const [PX, PY, PZ] = this.dim, cols = PX * PY, o = vec3(this.o.x, this.o.y, this.o.z);
    return Fn(() => {
      // Stepping off the surface first keeps walls from picking probes on their far side.
      const q = p.add(n.mul(0.2)).add(v.mul(0.05)).toVar();
      const g = q.sub(o).div(this.gap).toVar(), base = clamp(floor(g), vec3(0), vec3(PX - 2, PY - 2, PZ - 2)).toVar(), f = clamp(g.sub(base), 0, 1).toVar();
      const sum = vec3(0).toVar(), ws = float(1e-5).toVar(), en = octEncode(n).toVar();
      const side = this.room ? this.room.within(q).toVar() : float(0), strict = this.room ? this.room.open(q).oneMinus().toVar() : float(0);
      const at = (c: N, e: N, k: number): N => vec2(c.x.add(c.y.mul(PX)), c.z).mul(k + 2).add(1).add(e.mul(k)).div(vec2(cols * (k + 2), PZ * (k + 2)));
      for (let i = 0; i < 8; i++) {
        const off = vec3(i & 1, (i >> 1) & 1, i >> 2), c = base.add(off).toVar();
        const tri = mix(f.oneMinus(), f, off), pp = c.mul(this.gap).add(o).toVar(), to = pp.sub(q).toVar(), l = max(length(to), 1e-3).toVar(), d = to.div(l).toVar();
        const m = this.tDst.sample(at(c, octEncode(d.negate()), DN)).level(0).xyz.toVar();
        const gapv = l.sub(m.x).toVar(), va = abs(m.x.mul(m.x).sub(m.y)).add(0.0004);
        const cheb = select(gapv.lessThan(0), float(1), pow(va.div(va.add(gapv.mul(gapv))), 3));
        const face = dot(normalize(pp.sub(p)), n).mul(0.5).add(0.5).toVar();
        const w = face.mul(face).add(0.08).mul(max(cheb, 0.0002)).toVar();
        if (this.room) w.mulAssign(float(1).sub(abs(this.room.within(pp).sub(side)).mul(strict).mul(0.9995)));
        w.assign(select(m.x.lessThan(0.03).or(m.z.greaterThan(0.3)), float(1e-5), w).mul(tri.x.mul(tri.y).mul(tri.z).add(0.002)));
        sum.addAssign(this.tIrr.sample(at(c, en, IN)).level(0).xyz.mul(w)); ws.addAssign(w);
      }
      // If every probe is hidden from here, prefer dark over light borrowed through a wall.
      return sum.div(ws).mul(saturate(ws.mul(60)));
    })();
  }

  /** Forget everything, e.g. after the time of day jumps. */
  reset() { this.age = 0; }

  private readonly q = new THREE.Quaternion();
  private readonly m4 = new THREE.Matrix4();

  update(r: Renderer) {
    const rnd = () => Math.random() * 2 - 1;
    this.q.set(rnd(), rnd(), rnd(), rnd()).normalize();
    this.rot.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.q));
    this.keep.value = this.age < 2 ? 0 : Math.min(0.96, 1 - 1 / (this.age * 0.6 + 1));
    this.age++;
    this.tIrr.value = this.irr.read.texture;
    this.tDst.value = this.dst.read.texture;
    this.pRays.render(r, this.rays);
    this.pIrr.render(r, this.irr.write);
    this.pDst.render(r, this.dst.write);
    this.irr.swap(); this.dst.swap();
    this.tIrr.value = this.irr.read.texture;
    this.tDst.value = this.dst.read.texture;
  }
}
