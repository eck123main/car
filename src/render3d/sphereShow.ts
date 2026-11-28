import * as THREE from 'three';

/**
 * The Las Vegas Sphere's LED show: one shader, so the whole animation costs nothing but a uniform
 * per frame. It cycles through scenes the real one is known for, fading between them: a giant eye
 * that looks round and blinks, the Earth turning, a smiley, and fireworks. Scenes are drawn round
 * the side facing the track (u = 0.5 of the sphere's texture coordinates). Fogged like everything.
 */

const vertex = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const fragment = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float time;
varying vec2 vUv;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int k = 0; k < 4; k++) { v += a * noise(p); p *= 2.03; a *= 0.5; }
  return v;
}

// Picture coordinates: (0, 0) on the side facing the track, about -1..1 across what drivers see.
vec2 face() { return vec2((vUv.x - 0.5) * 4.0, (vUv.y - 0.5) * 2.6); }

vec3 eye(float t) {
  vec2 p = face();
  vec3 skin = mix(vec3(0.95, 0.72, 0.6), vec3(0.85, 0.55, 0.45), vUv.y);
  // Blinks every few seconds.
  float shut = smoothstep(0.0, 0.08, abs(fract(t / 4.3) - 0.5) * 2.0 - 0.86);
  float open = 0.62 * (1.0 - shut);
  float lid = 1.0 - smoothstep(open - 0.02, open + 0.02, abs(p.y) + p.x * p.x * open * 0.55);
  vec2 look = vec2(sin(t * 0.7) * 0.45, cos(t * 0.53) * 0.15);
  float r = length(p - look);
  vec3 iris = mix(vec3(0.1, 0.35, 0.85), vec3(0.3, 0.75, 1.0), smoothstep(0.1, 0.42, r));
  iris *= 0.8 + 0.25 * sin(atan(p.y - look.y, p.x - look.x) * 24.0);
  vec3 ball = mix(vec3(1.0), vec3(0.85, 0.75, 0.78), smoothstep(0.3, 1.2, length(p)));
  vec3 c = mix(ball, iris, 1.0 - smoothstep(0.42, 0.45, r));
  c = mix(c, vec3(0.02), 1.0 - smoothstep(0.15, 0.18, r));
  c += vec3(0.9) * (1.0 - smoothstep(0.03, 0.06, length(p - look - vec2(-0.1, 0.12))));
  return mix(skin, c, lid);
}

vec3 earth(float t) {
  vec2 p = vec2(vUv.x * 6.0 + t * 0.05 * 6.0, vUv.y * 3.0);
  float land = fbm(p * 1.3);
  vec3 sea = mix(vec3(0.02, 0.12, 0.35), vec3(0.05, 0.3, 0.6), fbm(p * 3.0));
  vec3 ground = mix(vec3(0.15, 0.45, 0.15), vec3(0.6, 0.5, 0.3), fbm(p * 4.0 + 3.0));
  vec3 c = mix(sea, ground, smoothstep(0.5, 0.53, land));
  c = mix(c, vec3(0.95), smoothstep(0.82, 0.92, abs(vUv.y - 0.5) * 2.0));
  float cloud = smoothstep(0.55, 0.8, fbm(p * 2.0 - vec2(t * 0.08, 0.0)));
  c = mix(c, vec3(1.0), cloud * 0.7);
  return c * (0.25 + 0.95 * smoothstep(-0.2, 0.7, cos((vUv.x - 0.42) * 6.2832)));
}

vec3 smiley(float t) {
  vec2 p = face();
  vec3 c = mix(vec3(1.0, 0.85, 0.1), vec3(1.0, 0.6, 0.05), smoothstep(-1.0, 1.2, -p.y));
  float wink = step(0.9, fract(t / 3.0));
  for (int k = 0; k < 2; k++) {
    float sx = k == 0 ? -0.42 : 0.42;
    vec2 q = p - vec2(sx, 0.32);
    float shape = k == 1 && wink > 0.5 ? abs(q.y) * 6.0 + abs(q.x) * 1.5 : length(q * vec2(1.6, 0.9)) * 4.0;
    c = mix(vec3(0.15, 0.08, 0.02), c, smoothstep(0.75, 0.85, shape));
  }
  float mouth = abs(length(p - vec2(0.0, 0.25)) - 0.75);
  float lower = step(p.y, -0.05);
  c = mix(vec3(0.15, 0.08, 0.02), c, max(1.0 - lower, smoothstep(0.05, 0.08, mouth)));
  return c;
}

vec3 fireworks(float t) {
  vec2 p = face();
  vec3 c = vec3(0.01, 0.01, 0.05);
  for (int k = 0; k < 5; k++) {
    float fk = float(k);
    float cycle = t * 0.6 + fk * 0.37;
    float id = floor(cycle);
    float age = fract(cycle);
    vec2 centre = vec2(hash(vec2(id, fk)) * 2.4 - 1.2, hash(vec2(fk, id)) * 1.2 - 0.3);
    vec3 col = 0.6 + 0.4 * cos(6.2832 * (hash(vec2(id + fk, 1.0)) + vec3(0.0, 0.33, 0.67)));
    vec2 d = p - centre;
    float a = atan(d.y, d.x);
    float spokes = pow(abs(sin(a * 9.0 + fk)), 12.0);
    float ring = 1.0 - smoothstep(0.0, 0.05, abs(length(d) - age * 0.9));
    c += col * ring * (0.3 + spokes) * (1.0 - age) * 1.6;
  }
  return c;
}

vec3 scene(int i, float t) {
  if (i == 0) return eye(t);
  if (i == 1) return earth(t);
  if (i == 2) return smiley(t);
  return fireworks(t);
}

void main() {
  float t = time;
  // Ten seconds a scene, a second's fade between them.
  float phase = mod(t / 10.0, 4.0);
  int a = int(floor(phase));
  float f = smoothstep(0.9, 1.0, fract(phase));
  // Only the scenes on screen are worked out.
  vec3 c0 = scene(a, t);
  vec3 c1 = f > 0.0 ? scene(a == 3 ? 0 : a + 1, t) : c0;
  vec3 col = mix(c0, c1, f);
  // LED pixels: a faint grid.
  vec2 cell = fract(vUv * vec2(360.0, 180.0));
  col *= 0.82 + 0.18 * step(0.18, cell.x) * step(0.18, cell.y);
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
  #include <fog_fragment>
}
`;

export function sphereShowMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 } }]),
    vertexShader: vertex,
    fragmentShader: fragment,
    fog: true,
  });
}
