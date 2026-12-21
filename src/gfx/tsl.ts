// The TSL node graph is dynamically typed, and three's typings for it reject a lot of valid
// shader code. Shader modules import from here instead and use `N` for "some node".
import * as TSL from 'three/tsl';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
const t = TSL as N;

export const {
  Fn, If, Loop, Break, Continue, Return, Discard, Switch, select,
  float, int, uint, bool, vec2, vec3, vec4, ivec2, ivec3, ivec4, uvec2, uvec3, uvec4, mat2, mat3, mat4,
  uniform, uniformArray, attribute, varying, texture, textureLoad, texture3D, cubeTexture, textureSize,
  instanceIndex, vertexIndex, outputStruct, struct, array, renderGroup, frameGroup,
  positionGeometry, normalGeometry, uv, screenUV, screenCoordinate, screenSize, frontFacing,
  abs, acos, asin, atan, ceil, clamp, cos, cross, degrees, distance, dot, exp, exp2, faceforward,
  floor, fract, inversesqrt, length, log, log2, max, min, mix, mod, negate, normalize, oneMinus,
  pow, pow2, pow3, pow4, radians, reciprocal, reflect, refract, round, saturate, sign, sin,
  smoothstep, sqrt, step, tan, trunc, fwidth, dFdx, dFdy, transpose, determinant, inverse, equal,
  all, any, not, and, or, bitAnd, bitOr, bitXor, shiftLeft, shiftRight, floatBitsToUint, uintBitsToFloat,
  countOneBits, property, varyingProperty, cameraPosition, depth, pointUV,
} = t;

export const PI = 3.141592653589793;
export const TAU = 6.283185307179586;

/** Declares a real shader function (compiled once, called many times) instead of an inlined one. */
export function fn(name: string, ret: string, inputs: [string, string][], body: (args: N[]) => N): N {
  return Fn(body).setLayout({ name, type: ret, inputs: inputs.map(([n, type]) => ({ name: n, type })) });
}
