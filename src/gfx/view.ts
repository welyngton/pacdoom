import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { at, Cell, CHERRY, COLS, deltaX, ROWS } from '../core/mazes';
import { DX, DY, DYING_SECONDS, type Sim } from '../core/sim';
import { cherries, GHOST_COLORS, Pacman, Specter } from './actors';
import { LOOKS, setAnisotropy, surfaces, type ThemeLook } from './materials';
import { Maze3D } from './maze3d';
import { MOON, Sky } from './sky';

const CAMERA_BACK = 0.98;
const CAMERA_HEIGHT = 0.86;
const SPARKS = 90;

interface Tier { ratio: number; mirror: number; bloom: boolean; shadow: number }
/** Do aparelho mais simples ao mais forte. O jogo desce sozinho se os quadros atrasarem. */
const TIERS: Tier[] = [
  { ratio: 0.75, mirror: 0, bloom: false, shadow: 1024 },
  { ratio: 1, mirror: 0, bloom: true, shadow: 1024 },
  { ratio: 1.35, mirror: 0.35, bloom: true, shadow: 1024 },
  { ratio: 2, mirror: 0.5, bloom: true, shadow: 2048 },
];
export type Quality = 'auto' | 'alta' | 'leve';

/** Direção da câmera, na mesma convenção da simulação: zero é norte. */
export class View {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(62, 1, 0.04, 80);
  private readonly mirrorCamera = new THREE.PerspectiveCamera();
  private readonly mirror: THREE.WebGLRenderTarget;
  private readonly mirrorMatrix = new THREE.Matrix4();
  private readonly mirrorOn = { value: 0 };
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  private readonly sky = new Sky();
  private readonly moon = new THREE.DirectionalLight(0xffffff, 2);
  private readonly lamp = new THREE.PointLight(0xffe0c0, 2, 6, 1.4);
  private readonly pac = new Pacman();
  private readonly ghosts = [0, 1, 2, 3].map((id) => new Specter(id));
  private readonly cherry = cherries();
  private readonly dust: THREE.Points;
  private readonly sparks: THREE.Points;
  private readonly sparkSpeed = new Float32Array(SPARKS * 3);
  private sparkLife = 0;
  private readonly labels = new Map<string, THREE.SpriteMaterial>();
  private readonly popups: THREE.Sprite[] = [];
  private maze?: Maze3D;
  private sim?: Sim;
  private tier: number;
  private auto = true;
  private slow = 0;
  private frames = 0;
  private back = CAMERA_BACK;
  private shake = 0;
  private w = 1;
  private h = 1;
  private envTarget?: THREE.WebGLRenderTarget;
  private readonly mobile = matchMedia('(any-pointer: coarse)').matches && Math.min(screen.width, screen.height) < 1100;

  constructor(parent: HTMLElement) {
    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }));
    this.canvas = renderer.domElement;
    parent.append(this.canvas);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.15;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    setAnisotropy(Math.min(this.mobile ? 4 : 16, renderer.capabilities.getMaxAnisotropy()));
    this.tier = this.mobile ? 2 : 3;

    this.mirror = new THREE.WebGLRenderTarget(16, 16, {
      type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
    });
    const target = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(renderer, target);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(16, 16), 0.45, 0.55, 1);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.moon.castShadow = true;
    const cam = this.moon.shadow.camera;
    cam.left = cam.bottom = -9;
    cam.right = cam.top = 9;
    cam.near = 1;
    cam.far = 30;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.02;
    this.moon.shadow.radius = 2.5;

    this.dust = this.makeDust();
    this.sparks = this.makeSparks();
    this.pac.size = 0.84;
    this.scene.add(this.sky, this.moon, this.moon.target, this.lamp, this.pac.root, this.cherry, this.dust, this.sparks, ...this.ghosts.map((g) => g.root));
    this.applyTier();
  }

  setQuality(q: Quality): void {
    this.auto = q === 'auto';
    this.tier = q === 'leve' ? 1 : q === 'alta' ? 3 : this.mobile ? 2 : 3;
    this.slow = this.frames = 0;
    this.applyTier();
  }

  get level(): number {
    return this.tier;
  }

  private applyTier(): void {
    const t = TIERS[this.tier];
    if (this.moon.shadow.mapSize.x !== t.shadow) {
      this.moon.shadow.mapSize.set(t.shadow, t.shadow);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    this.bloom.enabled = t.bloom;
    this.mirrorOn.value = t.mirror > 0 ? 1 : 0;
    this.resize(this.w, this.h);
  }

  resize(w: number, h: number): void {
    this.w = Math.max(1, w);
    this.h = Math.max(1, h);
    const t = TIERS[this.tier], ratio = Math.min(devicePixelRatio || 1, t.ratio);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(this.w, this.h);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(this.w, this.h);
    if (t.mirror) this.mirror.setSize(Math.ceil(this.w * ratio * t.mirror), Math.ceil(this.h * ratio * t.mirror));
    const aspect = this.w / this.h;
    this.camera.aspect = aspect;
    // Em tela estreita abre o ângulo para ainda se ver as entradas dos dois lados.
    const narrow = (2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(30)) / aspect) * 180) / Math.PI;
    this.camera.fov = Math.min(82, Math.max(62, narrow));
    this.camera.updateProjectionMatrix();
  }

  private makeDust(): THREE.Points {
    const n = 260, p = new Float32Array(n * 3);
    for (let i = 0; i < p.length; i++) p[i] = Math.random() * 8;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    const c = document.createElement('canvas');
    c.width = c.height = 32;
    const ctx = c.getContext('2d')!, grad = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 32, 32);
    const points = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.012, map: new THREE.CanvasTexture(c), transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    points.frustumCulled = false;
    return points;
  }

  private makeSparks(): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    const points = new THREE.Points(g, new THREE.PointsMaterial({
      size: 0.035, color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    points.frustumCulled = false;
    points.visible = false;
    return points;
  }

  /** Estouro de faíscas no lugar onde algo foi engolido. */
  burst(x: number, z: number, color: number): void {
    const p = this.sparks.geometry.getAttribute('position');
    for (let i = 0; i < SPARKS; i++) {
      p.setXYZ(i, this.near(x), 0.32, z);
      const a = Math.random() * Math.PI * 2, up = Math.random() * 2 - 0.5, s = 0.5 + Math.random() * 1.6;
      this.sparkSpeed.set([Math.cos(a) * s, up * 1.3 + 0.6, Math.sin(a) * s], i * 3);
    }
    (this.sparks.material as THREE.PointsMaterial).color.set(color).multiplyScalar(4);
    this.sparkLife = 1;
  }

  bump(amount: number): void {
    this.shake = Math.max(this.shake, amount);
  }

  load(sim: Sim): void {
    if (this.maze) {
      this.scene.remove(this.maze.group);
      this.maze.dispose();
    }
    const look = LOOKS[sim.def.theme], s = surfaces(sim.def.theme, this.mobile ? 512 : 1024);
    this.wire(s.wall, false);
    this.wire(s.floor, true);
    this.sim = sim;
    this.maze = new Maze3D(sim.maze, look, s);
    this.scene.add(this.maze.group);
    this.light(look);
    this.back = CAMERA_BACK;
  }

  private light(look: ThemeLook): void {
    this.sky.paint(look);
    this.moon.color.set(look.moon);
    this.moon.intensity = look.moonLight;
    this.scene.fog = new THREE.FogExp2(look.fog, 0.085);
    // O próprio céu ilumina e se reflete em tudo.
    const pmrem = new THREE.PMREMGenerator(this.renderer), room = new THREE.Scene();
    room.add(this.sky);
    this.envTarget?.dispose();
    this.envTarget = pmrem.fromScene(room, 0.02, 0.1, 100);
    pmrem.dispose();
    this.scene.add(this.sky);
    this.scene.environment = this.envTarget.texture;
    this.scene.environmentIntensity = look.ambient;
  }

  /** Dá cor à luz do néon e, no piso, soma o reflexo do corredor. */
  private wire(m: THREE.MeshStandardMaterial, floor: boolean): void {
    if (m.userData.neon) return;
    m.userData.neon = new THREE.Color();
    m.onBeforeCompile = (shader) => {
      shader.uniforms.neonTint = { value: m.userData.neon };
      const maps = THREE.ShaderChunk.lights_fragment_maps.replace(
        'lightMapTexel.rgb * lightMapIntensity',
        floor ? 'lightMapTexel.rgb * neonTint'
          // O relevo pega a luz do tubo mais próximo: o de cima ou o de baixo.
          : 'lightMapTexel.rgb * neonTint * clamp(0.6 + inverseTransformDirection(normal, viewMatrix).y * (vLightMapUv.y > 0.45 ? 1.7 : -1.7), 0.08, 2.2)');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 neonTint;')
        .replace('#include <lights_fragment_maps>', maps);
      if (!floor) return;
      shader.uniforms.mirrorMap = { value: this.mirror.texture };
      shader.uniforms.mirrorMatrix = { value: this.mirrorMatrix };
      shader.uniforms.mirrorOn = this.mirrorOn;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform mat4 mirrorMatrix;\nvarying vec4 vMirror;')
        .replace('#include <fog_vertex>', '#include <fog_vertex>\nvMirror = mirrorMatrix * modelMatrix * vec4(position, 1.0);');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D mirrorMap;\nuniform float mirrorOn;\nvarying vec4 vMirror;')
        .replace('#include <opaque_fragment>', `
          vec3 up = inverseTransformDirection(normal, viewMatrix);
          vec2 at = vMirror.xy / vMirror.w + up.xz * 0.05;
          vec3 seen = textureLod(mirrorMap, at, roughnessFactor * 7.0).rgb;
          float grazing = pow(1.0 - saturate(dot(normal, geometryViewDir)), 3.0);
          float gloss = pow(1.0 - roughnessFactor, 2.0);
          outgoingLight += min(seen, vec3(6.0)) * mirrorOn * gloss * (0.1 + 0.75 * grazing);
          #include <opaque_fragment>`);
    };
    m.envMapIntensity = floor ? 0.45 : 0.7;
    m.needsUpdate = true;
  }

  /** Traz uma coordenada para perto do jogador, do lado certo do túnel. */
  private near(x: number): number {
    const p = this.sim!.playerPosition().x;
    return p + deltaX(p, x);
  }

  private solid(x: number, z: number): boolean {
    const cy = Math.floor(z);
    return cy < 0 || cy >= ROWS || this.sim!.maze.cells[at(Math.floor(x), cy)] !== Cell.Floor;
  }

  private aim(dt: number, clock: number, lookBack: boolean): void {
    const sim = this.sim!, yaw = sim.yaw + (lookBack ? Math.PI : 0);
    const dx = Math.sin(yaw), dz = -Math.cos(yaw), p = sim.playerPosition();
    // A câmera fica atrás do jogador e encurta a distância antes de atravessar um muro.
    let free = 0;
    while (free < CAMERA_BACK && !this.solid(p.x - dx * (free + 0.16), p.y - dz * (free + 0.16))) free += 0.03;
    this.back = free < this.back ? free : this.back + (free - this.back) * (1 - Math.exp(-dt * 9));
    const close = 1 - this.back / CAMERA_BACK;
    const bob = sim.moving ? Math.sin(sim.walked * 5.4) * 0.006 : 0;
    this.shake = Math.max(0, this.shake - dt * 1.6);
    const s = this.shake * 0.03;
    const { camera } = this;
    camera.position.set(
      p.x - dx * this.back + Math.sin(clock * 61) * s,
      CAMERA_HEIGHT + close * 0.08 + Math.abs(bob) + Math.sin(clock * 73) * s,
      p.y - dz * this.back);
    camera.rotation.set(-0.235 - close * 0.35, -yaw, bob * 0.5, 'YXZ');
    camera.updateMatrixWorld();
  }

  render(dt: number, clock: number, lookBack = false): void {
    const { sim, maze } = this;
    if (!sim || !maze) return;
    this.aim(dt, clock, lookBack);
    const p = sim.playerPosition();
    const heading = (d: 0 | 1 | 2 | 3): number => Math.atan2(DX[d], DY[d]);
    const dying = sim.status === 'dying' ? sim.time / DYING_SECONDS : sim.status === 'over' ? 1 : -1;
    this.pac.update(dt, p.x, p.y, heading(sim.player.dir), sim.walked, sim.moving && sim.status === 'playing', dying);
    sim.ghosts.forEach((g, i) => {
      const q = sim.ghostPosition(g);
      const h = g.mode === 'house' ? Math.atan2(p.x - q.x, p.y - q.y) : heading(g.dir);
      this.ghosts[i].update(dt, clock, g, this.near(q.x), q.y, h, sim.fright, sim.status !== 'clear' && dying < 0.12);
    });
    this.cherry.visible = sim.cherry > 0 && (sim.cherry > 3 || Math.floor(sim.cherry * 6) % 2 === 0);
    this.cherry.position.set(this.near(CHERRY.x + 0.5), 0.27 + Math.sin(clock * 2.6) * 0.03, CHERRY.y + 0.5);
    this.cherry.rotation.y = clock * 1.6;
    maze.update(clock, sim.eaten, sim.status === 'clear' ? sim.time : 0);

    const { camera } = this;
    this.sky.position.copy(camera.position);
    this.sky.material.uniforms.time.value = clock;
    // As sombras acompanham o jogador em passos inteiros, para não tremerem.
    const sx = Math.round(p.x * 4) / 4, sz = Math.round(p.y * 4) / 4;
    this.moon.target.position.set(sx, 0, sz);
    this.moon.position.set(sx, 0, sz).addScaledVector(MOON, 15);
    this.lamp.position.set(camera.position.x, 0.98, camera.position.z);
    this.moveParticles(dt, clock);
    this.showPopups();

    if (this.mirrorOn.value) this.renderMirror(maze.floor);
    this.composer.render(dt);
    this.watchSpeed(dt);
  }

  private moveParticles(dt: number, clock: number): void {
    const c = this.camera.position, d = this.dust.geometry.getAttribute('position');
    const loop = (v: number, m: number, size: number): number => m - size / 2 + ((((v - m + size / 2) % size) + size) % size);
    for (let i = 0; i < d.count; i++) {
      d.setXYZ(i,
        loop(d.getX(i) + Math.sin(clock * 0.5 + i) * dt * 0.06, c.x, 8),
        loop(d.getY(i) + dt * 0.03, 0.7, 1.4),
        loop(d.getZ(i) + Math.cos(clock * 0.4 + i) * dt * 0.06, c.z, 8));
    }
    d.needsUpdate = true;
    this.sparkLife -= dt * 1.3;
    this.sparks.visible = this.sparkLife > 0;
    if (!this.sparks.visible) return;
    const s = this.sparks.geometry.getAttribute('position'), v = this.sparkSpeed;
    for (let i = 0; i < SPARKS; i++) {
      v[i * 3 + 1] -= dt * 4;
      const y = s.getY(i) + v[i * 3 + 1] * dt;
      if (y < 0.02) v[i * 3 + 1] = Math.abs(v[i * 3 + 1]) * 0.45;
      s.setXYZ(i, s.getX(i) + v[i * 3] * dt, Math.max(0.02, y), s.getZ(i) + v[i * 3 + 2] * dt);
    }
    s.needsUpdate = true;
    (this.sparks.material as THREE.PointsMaterial).opacity = Math.min(1, this.sparkLife * 1.5);
  }

  private showPopups(): void {
    const list = this.sim!.popups;
    while (this.popups.length < list.length) {
      const s = new THREE.Sprite();
      s.renderOrder = 10;
      this.popups.push(s);
      this.scene.add(s);
    }
    this.popups.forEach((s, i) => {
      const p = list[i];
      s.visible = !!p;
      if (!p) return;
      s.material = this.label(String(p.points));
      s.material.opacity = Math.min(1, (1 - p.t) * 2.5);
      s.position.set(this.near(p.x), 0.55 + p.t * 0.35, p.y);
      s.scale.set(0.5, 0.25, 1);
    });
  }

  private label(text: string): THREE.SpriteMaterial {
    let m = this.labels.get(text);
    if (!m) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 128;
      const g = c.getContext('2d')!;
      g.font = '84px "Russo One", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.lineWidth = 12;
      g.strokeStyle = 'rgba(0,0,0,.8)';
      g.strokeText(text, 128, 66);
      g.fillStyle = '#8ff4ff';
      g.fillText(text, 128, 66);
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      m = new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, fog: false });
      this.labels.set(text, m);
    }
    return m;
  }

  /** Desenha o corredor visto por baixo do piso; o material do piso soma essa imagem conforme o polimento. */
  private renderMirror(floor: THREE.Mesh): void {
    const { camera, mirrorCamera, renderer } = this;
    const forward = camera.getWorldDirection(new THREE.Vector3());
    mirrorCamera.position.set(camera.position.x, -camera.position.y, camera.position.z);
    mirrorCamera.up.set(0, 1, 0);
    mirrorCamera.lookAt(mirrorCamera.position.x + forward.x, mirrorCamera.position.y - forward.y, mirrorCamera.position.z + forward.z);
    mirrorCamera.projectionMatrix.copy(camera.projectionMatrix);
    mirrorCamera.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
    mirrorCamera.updateMatrixWorld();
    this.mirrorMatrix.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(mirrorCamera.projectionMatrix).multiply(mirrorCamera.matrixWorldInverse);
    floor.visible = this.dust.visible = false;
    const auto = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.mirror);
    renderer.clear();
    renderer.render(this.scene, mirrorCamera);
    renderer.setRenderTarget(null);
    renderer.shadowMap.autoUpdate = auto;
    floor.visible = this.dust.visible = true;
  }

  private watchSpeed(dt: number): void {
    if (!this.auto || this.tier === 0 || document.hidden) return;
    this.frames++;
    if (this.frames < 40) return; // os primeiros quadros compilam os materiais
    this.slow = this.slow * 0.97 + Math.min(0.1, dt) * 0.03;
    if (this.frames > 140 && this.slow > 0.0245) {
      this.tier--;
      this.frames = 0;
      this.slow = 0;
      this.applyTier();
    }
  }
}

export const cssColor = (id: number): string => `#${GHOST_COLORS[id].toString(16).padStart(6, '0')}`;
export const SPAN = COLS;
