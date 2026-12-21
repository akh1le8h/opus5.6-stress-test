// Sun, moon and stars: where they are for a given hour, and what they look like.
import * as THREE from 'three/webgpu';
import {
  abs, atan, clamp, cos, cross, dot, exp, float, floor, fn, Fn, fract, length, max, mix, normalize, pow, saturate, select, sin,
  smoothstep, sqrt, step, uniform, vec2, vec3, type N,
} from '../gfx/tsl';
import { fbm2, gnoise3, hash33, worley2 } from '../gfx/noise';
import { U } from '../gfx/frame';
import { E_MOON, E_SUN, transmittanceCPU, type Atmosphere } from './atmosphere';

// A summer evening at 42 degrees north: the sun goes down in the west-north-west, over the sea.
const LAT = THREE.MathUtils.degToRad(42);
const SUN_DECL = THREE.MathUtils.degToRad(17);
const MOON_DECL = THREE.MathUtils.degToRad(-4);
/** Hour at which the moon crosses the south. It is a few days before full and stands over the sea at night. */
const MOON_TRANSIT = 19.6;

const starSpin = uniform(new THREE.Matrix3()) as N;

function skyDir(hourAngle: number, decl: number, out: THREE.Vector3) {
  const c = Math.cos(decl), s = Math.sin(decl), ch = Math.cos(hourAngle);
  const north = Math.cos(LAT) * s - Math.sin(LAT) * c * ch;
  return out.set(-c * Math.sin(hourAngle), Math.sin(LAT) * s + Math.cos(LAT) * c * ch, -north).normalize();
}

const _m = new THREE.Matrix4(), _axis = new THREE.Vector3(0, Math.sin(LAT), -Math.cos(LAT));

/** Moves sun, moon and stars to `hour` (0..24) and sets the light uniforms. */
export function setHour(hour: number) {
  const H = THREE.MathUtils.degToRad((hour - 12) * 15);
  const Hm = THREE.MathUtils.degToRad((hour - MOON_TRANSIT) * 15);
  const sun = skyDir(H, SUN_DECL, U.sunDir.value), moon = skyDir(Hm, MOON_DECL, U.moonDir.value);
  const ts = transmittanceCPU(sun.y), tm = transmittanceCPU(moon.y);
  U.sunColor.value.setRGB(ts[0] * E_SUN, ts[1] * E_SUN, ts[2] * E_SUN);
  U.moonColor.value.setRGB(tm[0] * E_MOON * 0.86, tm[1] * E_MOON * 0.95, tm[2] * E_MOON * 1.12);
  const ls = U.sunColor.value.g, lm = U.moonColor.value.g;
  const useSun = ls > lm;
  U.lightDir.value.copy(useSun ? sun : moon);
  U.lightColor.value.copy(useSun ? U.sunColor.value : U.moonColor.value);
  U.night.value = 1 - THREE.MathUtils.smoothstep(sun.y, -0.14, 0.02);
  _m.makeRotationAxis(_axis, H);
  starSpin.value.setFromMatrix4(_m);
}

/** One layer of point stars on a cube-mapped grid. */
const starLayer = fn('starLayer', 'vec3', [['d', 'vec3'], ['cells', 'float'], ['px', 'float'], ['rare', 'float']], ([d, cells, px, rare]) => {
  const a = abs(d).toVar();
  const m = max(a.x, max(a.y, a.z));
  const face = select(a.x.greaterThanEqual(m), vec3(d.y, d.z, d.x.sign().add(2)), select(a.y.greaterThanEqual(m), vec3(d.x, d.z, d.y.sign().add(6)), vec3(d.x, d.y, d.z.sign().add(10)))).toVar();
  const p = face.xy.div(m).mul(cells).toVar();
  const c = floor(p);
  const h = hash33(vec3(c, face.z.mul(37).add(cells))).toVar();
  const h2 = hash33(vec3(c.add(77), face.z.mul(11))).toVar();
  const q = fract(p).sub(h.xy.mul(0.7).add(0.15));
  const r = length(q).div(cells).div(px);
  // Magnitudes follow a steep power law: a few bright stars, many faint ones.
  const mag = pow(h.z, rare);
  const col = mix(vec3(1, 0.72, 0.48), vec3(0.66, 0.8, 1.0), smoothstep(0.1, 0.75, h2.x));
  return col.mul(mag).mul(exp(r.mul(r).mul(-1.9)));
});

const milkyWay = fn('milkyWay', 'vec3', [['d', 'vec3']], ([d]) => {
  const n = normalize(vec3(0.42, 0.5, 0.76));
  const h = dot(d, n).toVar();
  const lon = atan(dot(d, normalize(cross(n, vec3(0, 1, 0)))), dot(d, normalize(cross(n, cross(n, vec3(0, 1, 0)))))).toVar();
  const wob = gnoise3(d.mul(3), float(64)).mul(0.07).add(gnoise3(d.mul(8), float(64)).mul(0.03));
  const b = exp(pow(abs(h.add(wob.mul(0.5))).div(0.15), 1.6).negate());
  const core = exp(pow(abs(h).div(0.09), 2).negate()).mul(exp(pow(lon.sub(0.6).div(0.9), 2).negate()));
  const cloudy = gnoise3(d.mul(7), float(64)).mul(0.5).add(gnoise3(d.mul(17), float(64)).mul(0.3)).add(gnoise3(d.mul(41), float(64)).mul(0.2)).mul(0.5).add(0.5);
  const dust = smoothstep(0.42, 0.62, gnoise3(d.mul(5).add(9), float(64)).mul(0.45).add(gnoise3(d.mul(13).add(3), float(64)).mul(0.3)).add(0.5).add(exp(pow(abs(h.add(wob)).div(0.05), 2).negate()).mul(0.22)));
  const v = b.mul(cloudy.mul(0.9).add(0.25)).add(core.mul(0.8)).mul(float(1).sub(dust.mul(0.78)));
  return mix(vec3(0.62, 0.74, 1), vec3(1, 0.83, 0.62), core.mul(0.7)).mul(v);
});

const moonSurface = fn('moonSurface', 'float', [['p', 'vec2']], ([p]) => {
  // Maria as broad dark plains, highlands bright and pocked, a few rayed craters.
  const m = smoothstep(-0.12, 0.3, fbm2(p.mul(1.25).add(vec2(3.1, 7.7)), vec2(64), 4, 0.5, 5));
  const w = worley2(p.mul(5).add(20), vec2(64), float(1), float(2)), w2 = worley2(p.mul(13).add(20), vec2(64), float(1), float(4));
  const pits = smoothstep(0.42, 0.3, w.x).mul(0.12).add(smoothstep(0.4, 0.3, w2.x).mul(0.08));
  const ray = exp(length(p.sub(vec2(-0.15, 0.62))).mul(-6)).mul(0.35).add(exp(length(p.sub(vec2(-0.42, -0.12))).mul(-10)).mul(0.25));
  return mix(float(0.42), float(0.92), m).sub(pits).add(ray).add(fbm2(p.mul(9), vec2(64), 3, 0.5, 9).mul(0.08));
});

/** Radiance of everything beyond the clouds along a view direction. `px` is the angular size of a pixel. */
export function background(atm: Atmosphere, dir: N, px: N): N {
  return Fn(() => {
    const d = normalize(dir).toVar();
    const above = atm.extinction(d).toVar();
    const col = atm.sky(d).toVar();

    // Sun: limb-darkened disc, clamped to what a half-float buffer can hold.
    const cs = dot(d, U.sunDir), rs = float(0.00465);
    const as = sqrt(max(float(1).sub(cs), 0).mul(2)).toVar();
    const edge = smoothstep(rs.add(px.mul(0.7)), rs.sub(px.mul(0.7)), as);
    const mu = sqrt(max(float(1).sub(pow(as.div(rs), 2)), 0.0));
    const limb = vec3(1).sub(vec3(0.4, 0.5, 0.62).mul(float(1).sub(mu)));
    col.addAssign(above.mul(limb).mul(edge).mul(5200));

    // Moon, slightly enlarged, lit from the real sun direction.
    const M = U.moonDir, rm = float(0.0064);
    const tx = normalize(cross(vec3(0, 1, 0), M)), ty = cross(M, tx);
    const q = vec2(dot(d, tx), dot(d, ty)).div(rm).toVar();
    const l2 = dot(q, q).toVar();
    const inMoon = smoothstep(float(1).add(px.div(rm)), float(1).sub(px.div(rm)), sqrt(l2)).mul(step(0, dot(d, M)));
    const n = tx.mul(q.x).add(ty.mul(q.y)).sub(M.mul(sqrt(max(float(1).sub(l2), 0))));
    const lit = pow(saturate(dot(n, U.sunDir).add(0.03)), 0.6);
    const moonCol = vec3(1.0, 0.97, 0.9).mul(moonSurface(q)).mul(lit).mul(0.62);

    // Stars fade behind the sky's own brightness simply by being dim.
    const s = starSpin.mul(d).toVar();
    const sp = max(px.mul(0.62), float(0.00028));
    const twinkle = sin(U.time.mul(7).add(hash33(floor(s.mul(60))).x.mul(40))).mul(0.18).add(0.92);
    const stars = starLayer(s, float(26), sp.mul(1.15), float(26)).mul(0.13)
      .add(starLayer(s, float(70), sp, float(18)).mul(0.04))
      .add(starLayer(s, float(160), sp, float(9)).mul(0.010)).mul(twinkle);
    const deep = stars.add(milkyWay(s).mul(0.00095)).add(vec3(0.00016, 0.00021, 0.0003));
    col.addAssign(above.mul(mix(deep.mul(smoothstep(-0.02, 0.14, U.sunDir.y.negate())), moonCol, inMoon)));
    return col;
  })();
}
void clamp; void cos;
