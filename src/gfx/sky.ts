import * as THREE from 'three';
import type { ThemeLook } from './materials';

/** Direção da lua, usada também pela luz que faz as sombras. */
export const MOON = new THREE.Vector3(-0.42, 0.8, -0.43).normalize();
/** No céu a lua aparece mais baixa do que a luz sugere, para caber acima dos muros. */
const DISC = new THREE.Vector3(-0.5, 0.42, -0.76).normalize();

export class Sky extends THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial> {
  constructor() {
    super(new THREE.SphereGeometry(60, 32, 20), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        top: { value: new THREE.Color() }, low: { value: new THREE.Color() }, cloud: { value: new THREE.Color() },
        moon: { value: new THREE.Color() }, dir: { value: DISC }, time: { value: 0 }, fogColor: { value: new THREE.Color() },
      },
      vertexShader: `varying vec3 vDir;
        void main() { vDir = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0); gl_Position.z = gl_Position.w; }`,
      fragmentShader: `varying vec3 vDir; uniform vec3 top, low, cloud, moon, dir, fogColor; uniform float time;
        float h(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
        float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 5; i++) { s += n(p) * a; p = p * 2.03 + 17.1; a *= 0.5; } return s; }
        void main() {
          vec3 d = normalize(vDir);
          float up = max(d.y, 0.0);
          vec3 c = mix(low, top, pow(up, 0.55));
          float m = max(dot(d, dir), 0.0);
          vec2 p = d.xz / (d.y + 0.22) * 1.5 + time * 0.012;
          float warp = fbm(p * 0.8 + 5.0);
          float k = fbm(p + warp * 1.6);
          float cover = smoothstep(0.42, 0.78, k) * smoothstep(-0.02, 0.2, d.y);
          float star = step(0.9965, h(floor(d.xz / (d.y + 0.4) * 190.0))) * smoothstep(0.1, 0.5, d.y);
          c += star * 0.7 * (1.0 - cover);
          float disc = smoothstep(0.9983, 0.9988, m);
          float craters = 0.72 + 0.4 * fbm(d.xy * 60.0);
          c += moon * disc * craters * 2.2 * (1.0 - cover * 0.8);
          c += moon * (pow(m, 90.0) * 0.35 + pow(m, 10.0) * 0.1);
          float rim = fbm(p + warp * 1.6 + dir.xz * 0.12);
          vec3 lit = cloud * (0.16 + 0.75 * clamp((k - rim) * 5.0 + 0.35, 0.0, 1.0)) + moon * pow(m, 16.0) * 0.35;
          c = mix(c, lit, cover * 0.85);
          c = mix(fogColor, c, smoothstep(-0.01, 0.16, d.y));
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.frustumCulled = false;
    this.renderOrder = -1;
  }

  paint(look: ThemeLook): void {
    const u = this.material.uniforms;
    (u.top.value as THREE.Color).set(look.sky[0]);
    (u.low.value as THREE.Color).set(look.sky[1]);
    (u.cloud.value as THREE.Color).set(look.sky[2]);
    (u.fogColor.value as THREE.Color).set(look.fog);
    (u.moon.value as THREE.Color).set(look.moon);
  }
}
