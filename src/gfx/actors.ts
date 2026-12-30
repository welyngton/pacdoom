import * as THREE from 'three';
import type { Ghost } from '../core/sim';
import { fbm } from './noise';

export const GHOST_COLORS = [0xff1a10, 0xff6fb4, 0x18d4f4, 0xff8a14] as const;
export type Wrap = (x: number) => number;

const RADIUS = 0.215;

/** Relevo fino de couro, para nenhuma pele ficar lisa como plástico. */
function leather(scale: number): THREE.DataTexture {
  const n = 256, h = new Float32Array(n * n), data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) h[y * n + x] = fbm(x / n, y / n, 28, 28, 4, 201);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 4;
    const dx = h[y * n + ((x + n - 1) % n)] - h[y * n + ((x + 1) % n)], dy = h[((y + n - 1) % n) * n + x] - h[((y + 1) % n) * n + x];
    data[k] = 128 + dx * scale; data[k + 1] = 128 + dy * scale; data[k + 2] = 240; data[k + 3] = 255;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.repeat.set(3, 2);
  t.needsUpdate = true;
  return t;
}

const skin = leather(420);
const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  o.castShadow = true;
  return o;
};

/** Olho de vidro: globo, íris e pupila pintadas na própria esfera. */
function eyeball(iris: string, glow: number): THREE.MeshPhysicalMaterial {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4efe6';
  g.fillRect(0, 0, 256, 128);
  g.strokeStyle = 'rgba(190,30,20,.35)';
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2, r = 30 + (i % 4) * 5;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 60, 64 + Math.sin(a) * 60);
    g.quadraticCurveTo(64 + Math.cos(a + 0.2) * 46, 64 + Math.sin(a + 0.2) * 46, 64 + Math.cos(a) * r, 64 + Math.sin(a) * r);
    g.stroke();
  }
  const grad = g.createRadialGradient(64, 64, 8, 64, 64, 25);
  grad.addColorStop(0, '#000');
  grad.addColorStop(0.42, '#000');
  grad.addColorStop(0.5, iris);
  grad.addColorStop(0.9, iris);
  grad.addColorStop(1, '#100804');
  g.fillStyle = grad;
  g.beginPath();
  g.arc(64, 64, 25, 0, 7);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshPhysicalMaterial({ map: t, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, emissive: 0xffffff, emissiveMap: t, emissiveIntensity: glow });
}
/** O centro da íris, em u = 0,25, já aponta para +z numa esfera do three. */
const eyeGeometry = new THREE.SphereGeometry(1, 28, 20);

interface Limb { pivot: THREE.Group; end: THREE.Object3D }

/** O jogador: duas meias esferas que abrem como mandíbulas, com braços, luvas e botas. */
export class Pacman {
  readonly root = new THREE.Group();
  size = 1;
  private readonly body = new THREE.Group();
  private readonly top = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly arms: Limb[] = [];
  private readonly legs: Limb[] = [];
  private heading = -Math.PI / 2;

  constructor() {
    const yellow = new THREE.MeshPhysicalMaterial({
      color: 0xffb400, roughness: 0.42, clearcoat: 0.6, clearcoatRoughness: 0.18, normalMap: skin, normalScale: new THREE.Vector2(0.22, 0.22),
      emissive: 0xff9a00, emissiveIntensity: 0.05,
    });
    const mouth = new THREE.MeshPhysicalMaterial({ color: 0x5a0608, roughness: 0.3, clearcoat: 0.6, side: THREE.DoubleSide });
    const tongue = new THREE.MeshPhysicalMaterial({ color: 0xc8283a, roughness: 0.35, clearcoat: 0.7 });
    const boot = new THREE.MeshPhysicalMaterial({ color: 0xa81408, roughness: 0.42, clearcoat: 0.4, normalMap: skin });
    const glove = new THREE.MeshStandardMaterial({ color: 0xe86a10, roughness: 0.7, normalMap: skin });
    const dark = new THREE.MeshStandardMaterial({ color: 0x120c08, roughness: 0.6 });
    const limb = new THREE.MeshPhysicalMaterial({ color: 0xe0a400, roughness: 0.5, normalMap: skin, normalScale: new THREE.Vector2(0.3, 0.3) });

    const half = new THREE.SphereGeometry(RADIUS, 56, 28, 0, Math.PI * 2, 0, Math.PI / 2);
    const disc = new THREE.CircleGeometry(RADIUS * 0.985, 48).rotateX(Math.PI / 2);
    this.top.add(mesh(half, yellow), mesh(disc, mouth));
    const lower = mesh(half, yellow);
    lower.rotation.z = Math.PI;
    const floor = mesh(disc, mouth);
    const lick = mesh(new THREE.SphereGeometry(1, 20, 12), tongue, 0, 0.005, 0.085);
    lick.scale.set(0.07, 0.02, 0.1);
    this.jaw.add(lower, floor, lick);
    for (const side of [-1, 1]) {
      const eye = mesh(eyeGeometry, eyeball('#3a6a20', 0.12), side * 0.078, 0.118, 0.142);
      eye.scale.setScalar(0.047);
      eye.rotation.set(-0.15, side * 0.2, 0);
      const brow = mesh(new THREE.CapsuleGeometry(0.012, 0.055, 4, 10), dark, side * 0.08, 0.176, 0.142);
      brow.rotation.set(-0.5, 0, Math.PI / 2 + side * 0.35);
      this.top.add(eye, brow);

      const arm = new THREE.Group();
      arm.position.set(side * 0.195, -0.02, 0);
      const fore = mesh(new THREE.CapsuleGeometry(0.02, 0.09, 4, 10), limb, side * 0.03, -0.045, 0);
      fore.rotation.z = side * 0.55;
      const hand = new THREE.Group();
      hand.position.set(side * 0.062, -0.1, 0);
      const palm = mesh(new THREE.SphereGeometry(0.04, 18, 14), glove);
      palm.scale.set(0.85, 1, 1.05);
      const cuff = mesh(new THREE.TorusGeometry(0.028, 0.011, 8, 18), glove, -side * 0.012, 0.032, 0);
      cuff.rotation.x = Math.PI / 2;
      hand.add(palm, cuff, mesh(new THREE.CapsuleGeometry(0.012, 0.022, 4, 8), glove, -side * 0.028, 0.004, 0.028));
      arm.add(fore, hand);
      this.arms.push({ pivot: arm, end: hand });

      const leg = new THREE.Group();
      leg.position.set(side * 0.085, -0.17, 0);
      leg.add(mesh(new THREE.CapsuleGeometry(0.024, 0.08, 4, 10), limb, 0, -0.045, 0));
      const foot = new THREE.Group();
      foot.position.set(0, -0.105, 0.012);
      const toe = mesh(new THREE.SphereGeometry(0.046, 20, 14), boot, 0, 0.004, 0.032);
      toe.scale.set(0.95, 0.72, 1.35);
      const sole = mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.016, 20), dark, 0, -0.024, 0.03);
      sole.scale.set(0.95, 1, 1.45);
      foot.add(toe, sole, mesh(new THREE.CylinderGeometry(0.036, 0.04, 0.05, 18), boot, 0, 0.026, -0.008));
      leg.add(foot);
      this.legs.push({ pivot: leg, end: foot });
    }
    this.body.add(this.top, this.jaw, ...this.arms.map((a) => a.pivot), ...this.legs.map((l) => l.pivot));
    this.root.add(this.body);
  }

  /** `dying` vai de 0 a 1; negativo é vivo. */
  update(dt: number, x: number, z: number, heading: number, walked: number, moving: boolean, dying: number): void {
    let turn = (heading - this.heading) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    this.heading += turn * (1 - Math.exp(-dt * 16));
    const phase = walked * 5.4, s = Math.sin(phase), run = moving ? 1 : 0.12;
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, this.heading, 0);
    this.root.scale.setScalar(this.size);
    this.body.position.y = 0.325 + Math.abs(Math.cos(phase)) * 0.018 * run;
    this.body.rotation.set(moving ? 0.1 : 0, 0, s * 0.035 * run);
    const open = 0.06 + (moving ? Math.abs(Math.sin(walked * 6.2)) * 0.62 : 0.05);
    this.top.rotation.x = -open;
    this.jaw.rotation.x = open * 0.75;
    [-1, 1].forEach((side, i) => {
      this.arms[i].pivot.rotation.x = s * side * 0.95 * run;
      this.legs[i].pivot.rotation.x = -s * side * 0.85 * run;
      this.legs[i].end.rotation.x = Math.max(0, Math.cos(phase) * side) * 0.6 * run;
    });
    if (dying >= 0) {
      // Abre a boca até sumir, girando, como na animação clássica.
      const k = Math.min(1, dying * 1.15);
      this.top.rotation.x = -0.1 - k * 1.5;
      this.jaw.rotation.x = 0.1 + k * 1.5;
      this.root.rotation.y = this.heading + k * k * 14;
      this.root.scale.setScalar(this.size * Math.max(0.001, 1 - Math.max(0, k - 0.45) / 0.55));
      this.root.position.y = Math.max(0, k - 0.45) * 0.6;
    }
  }
}

const HEM = 0.055, NECK = 0.42, FOLDS = 9;

/** Mortalha com dobras que se abrem na barra. */
function shroud(): THREE.BufferGeometry {
  const rings = 40, segments = 90, pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let j = 0; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2;
      let r: number, y: number;
      if (t < 0.42) {
        const q = (t / 0.42) * (Math.PI / 2);
        r = Math.sin(q) * 0.205;
        y = NECK + Math.cos(q) * 0.215;
      } else {
        const q = (t - 0.42) / 0.58;
        r = 0.205 + q * q * 0.035;
        y = NECK - q * (NECK - HEM);
        r += Math.cos(a * FOLDS) * 0.024 * q + Math.sin(a * 4 + 1) * 0.01 * q;
        y += Math.cos(a * FOLDS) * 0.03 * q * q * q;
      }
      pos.push(Math.sin(a) * r, y, Math.cos(a) * r);
      uv.push((i / segments) * 2, t);
    }
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < segments; i++) {
    const a = j * (segments + 1) + i, b = a + segments + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Chifre curvo que afina. */
function horn(): THREE.BufferGeometry {
  const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.075, 0.035, 0), new THREE.Vector3(0.062, 0.14, 0.02));
  const g = new THREE.TubeGeometry(curve, 18, 0.028, 12, false), p = g.getAttribute('position');
  const c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let j = 0; j <= 18; j++) {
    curve.getPointAt(j / 18, c);
    const k = (1 - (j / 18) ** 1.4) * (1 + 0.1 * Math.sin(j * 2.4));
    for (let i = 0; i <= 12; i++) {
      const n = j * 13 + i;
      v.fromBufferAttribute(p, n).sub(c).multiplyScalar(k).add(c);
      p.setXYZ(n, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

const shroudGeometry = shroud(), hornGeometry = horn(), fang = new THREE.ConeGeometry(0.0125, 0.045, 10);

const BLUE = new THREE.Color(0x1028ff), WHITE = new THREE.Color(0xdfe6ff);

/** Fantasma: tecido que ondula, borda acesa, olhos de vidro, presas e chifres. */
export class Specter {
  readonly root = new THREE.Group();
  readonly light: THREE.PointLight;
  private readonly body = new THREE.Group();
  private readonly fierce = new THREE.Group();
  private readonly meek = new THREE.Group();
  private readonly eyes = new THREE.Group();
  private readonly cloth: THREE.MeshPhysicalMaterial;
  private readonly time = { value: 0 };
  private readonly rim = { value: new THREE.Color() };
  private readonly color: THREE.Color;
  private heading = 0;

  constructor(readonly id: number) {
    this.color = new THREE.Color(GHOST_COLORS[id]);
    this.cloth = new THREE.MeshPhysicalMaterial({
      color: this.color, roughness: 0.62, sheen: 1, sheenRoughness: 0.4, sheenColor: this.color, side: THREE.DoubleSide,
      normalMap: skin, normalScale: new THREE.Vector2(0.4, 0.4),
    });
    this.cloth.onBeforeCompile = (shader) => {
      shader.uniforms.time = this.time;
      shader.uniforms.rim = this.rim;
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float time;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float hem = smoothstep(0.42, 1.0, uv.y);
          float a = uv.x * 3.14159265;
          transformed.xz *= 1.0 + hem * 0.09 * sin(a * 5.0 + time * 5.0 + uv.y * 6.0);
          transformed.y += hem * hem * 0.022 * sin(a * 7.0 - time * 7.0);
          transformed.z -= hem * hem * 0.05;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 rim;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float facing = abs(dot(normalize(normal), normalize(vViewPosition)));
          totalEmissiveRadiance += rim * (0.07 + 1.5 * pow(1.0 - facing, 2.6));`);
    };
    const bone = new THREE.MeshPhysicalMaterial({ color: 0xcdb892, roughness: 0.4, clearcoat: 0.3 });
    const void_ = new THREE.MeshStandardMaterial({ color: 0x080002, roughness: 0.25 });
    const lamp = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: 0xffd8b8, emissiveIntensity: 2.6 });

    this.body.add(mesh(shroudGeometry, this.cloth));
    const glass = eyeball(['#e02000', '#e02070', '#1080e0', '#e07000'][id], 0.35);
    for (const side of [-1, 1]) {
      const eye = mesh(eyeGeometry, glass, side * 0.078, 0.465, 0.165);
      eye.scale.set(0.05, 0.06, 0.042);
      eye.rotation.set(0.06, side * 0.22, 0);
      this.eyes.add(eye);
      const brow = mesh(new THREE.CapsuleGeometry(0.017, 0.075, 4, 10), this.browMaterial(), side * 0.082, 0.522, 0.176);
      brow.rotation.set(-0.35, 0, Math.PI / 2 + side * 0.5);
      const h = mesh(hornGeometry, bone, side * 0.1, 0.585, 0);
      h.scale.x = side;
      this.fierce.add(brow, h);
      const dot = mesh(eyeGeometry, lamp, side * 0.07, 0.47, 0.185);
      dot.scale.set(0.022, 0.028, 0.014);
      this.meek.add(dot);
    }
    const maw = mesh(eyeGeometry, void_, 0, 0.345, 0.172);
    maw.scale.set(0.095, 0.05, 0.05);
    this.fierce.add(maw);
    for (let i = -2; i <= 2; i++) {
      const up = mesh(fang, bone, i * 0.032, 0.372 - Math.abs(i) * 0.005, 0.218 - Math.abs(i) * 0.009);
      up.rotation.x = Math.PI;
      const down = mesh(fang, bone, i * 0.032 + 0.016, 0.318 + Math.abs(i) * 0.004, 0.216 - Math.abs(i) * 0.009);
      down.scale.setScalar(0.8);
      this.fierce.add(up);
      if (i < 2) this.fierce.add(down);
    }
    const zigzag = new THREE.CatmullRomCurve3(
      Array.from({ length: 9 }, (_, i) => new THREE.Vector3((i - 4) * 0.026, 0.335 + (i % 2) * 0.026, 0.212 - ((i - 4) / 4) ** 2 * 0.05)), false, 'catmullrom', 0.1);
    this.meek.add(mesh(new THREE.TubeGeometry(zigzag, 48, 0.0065, 6), lamp));
    this.body.add(this.fierce, this.meek);
    this.root.add(this.body, this.eyes);
    this.light = new THREE.PointLight(this.color, 1.6, 3.2, 1.7);
    this.light.position.set(0, 0.35, 0);
    this.root.add(this.light);
  }

  private brow?: THREE.Material;
  private browMaterial(): THREE.Material {
    return (this.brow ??= new THREE.MeshStandardMaterial({ color: this.color.clone().multiplyScalar(0.45), roughness: 0.6 }));
  }

  update(dt: number, clock: number, g: Ghost, x: number, z: number, heading: number, fright: number, visible: boolean): void {
    this.root.visible = visible;
    let turn = (heading - this.heading) % (Math.PI * 2);
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    this.heading += turn * (1 - Math.exp(-dt * 12));
    this.root.position.set(x, 0.03 + Math.sin(clock * 3 + this.id * 1.7) * 0.022, z);
    this.root.rotation.y = this.heading;
    this.time.value = clock + this.id * 3;
    const eyesOnly = g.mode === 'eyes' || g.mode === 'entering';
    const flash = g.frightened && fright < 2 && Math.floor(fright * 5) % 2 === 0;
    this.body.visible = !eyesOnly;
    this.eyes.visible = !g.frightened;
    this.fierce.visible = !g.frightened;
    this.meek.visible = g.frightened;
    const c = g.frightened ? (flash ? WHITE : BLUE) : this.color;
    this.cloth.color.copy(c).multiplyScalar(g.frightened ? 0.5 : 0.85);
    this.cloth.sheenColor.copy(c).multiplyScalar(0.6);
    this.rim.value.copy(c).multiplyScalar(g.frightened ? 1.5 : 1);
    this.light.color.copy(eyesOnly ? WHITE : c);
    this.light.intensity = eyesOnly ? 0.3 : 0.9;
  }
}

/** Par de cerejas envernizadas, com cabinho e folha. */
export function cherries(): THREE.Group {
  const group = new THREE.Group();
  const red = new THREE.MeshPhysicalMaterial({ color: 0xb00010, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.04, emissive: 0x700008, emissiveIntensity: 0.5 });
  const stem = new THREE.MeshStandardMaterial({ color: 0x5a7a20, roughness: 0.6 });
  const leaf = new THREE.MeshPhysicalMaterial({ color: 0x2f7a18, roughness: 0.4, clearcoat: 0.3, side: THREE.DoubleSide });
  const berry = new THREE.SphereGeometry(0.088, 36, 24), p = berry.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), r = Math.hypot(x, z);
    if (y > 0) p.setY(i, y - 0.03 * Math.exp(-((r / 0.03) ** 2)));
  }
  berry.computeVertexNormals();
  const tip = new THREE.Vector3(0.02, 0.27, 0);
  for (const [x, y, z] of [[-0.085, 0, 0], [0.085, -0.02, 0.02]]) {
    group.add(mesh(berry, red, x, y, z));
    const curve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(x, y + 0.055, z), new THREE.Vector3(x * 0.9, y + 0.18, z), tip);
    group.add(mesh(new THREE.TubeGeometry(curve, 16, 0.007, 8), stem));
  }
  const blade = new THREE.SphereGeometry(1, 20, 12);
  const l = mesh(blade, leaf, 0.09, 0.265, 0);
  l.scale.set(0.075, 0.006, 0.034);
  l.rotation.set(0.3, 0.2, -0.25);
  group.add(l);
  return group;
}
