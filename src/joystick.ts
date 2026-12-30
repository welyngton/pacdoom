import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Stick } from './core/sim';

const TILT = 0.42;
const BUTTON = new THREE.Vector3(-0.62, 0.36, -0.62);

/**
 * O manche do Atari 2600: base preta, anel laranja, fole de borracha e botão vermelho.
 * É arrastado com o dedo; também vale arrastar direto na cena, a partir de onde o dedo pousou.
 */
export class Joystick {
  stick: Stick = null;
  /** Botão vermelho: olhar para trás enquanto estiver apertado. */
  button = false;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(27, 1, 0.1, 20);
  private readonly lever = new THREE.Group();
  private readonly cap: THREE.Mesh;
  private readonly held = new Map<number, 'stick' | 'button'>();
  private origin = { x: 0, y: 0 };
  private goal = { x: 0, y: 0 };
  private now = { x: 0, y: 0 };
  private pressed = 0;
  private dirty = true;

  constructor(private readonly host: HTMLElement, scene3d: HTMLElement, private readonly active: () => boolean) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.enabled = true;
    host.append(this.renderer.domElement);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;
    pmrem.dispose();
    this.camera.position.set(0, 5.3, 3.3);
    this.camera.lookAt(0, 0.28, 0.03);
    const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
    sun.position.set(-2.2, 5, 1.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    Object.assign(sun.shadow.camera, { left: -2, right: 2, top: 2, bottom: -2 });
    this.scene.add(sun);
    this.cap = this.build();
    this.resize();
    new ResizeObserver(() => this.resize()).observe(host);
    for (const el of [host, scene3d]) {
      el.addEventListener('pointerdown', (e) => this.down(e, el === host));
      el.addEventListener('pointermove', (e) => this.move(e));
      for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(type, (e) => this.up(e));
    }
  }

  private build(): THREE.Mesh {
    const add = (g: THREE.BufferGeometry, m: THREE.Material, y: number, parent: THREE.Object3D = this.scene): THREE.Mesh => {
      const o = new THREE.Mesh(g, m);
      o.position.y = y;
      o.castShadow = o.receiveShadow = true;
      parent.add(o);
      return o;
    };
    const plastic = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.55 });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x0b0b0b, roughness: 0.82 });
    add(new RoundedBoxGeometry(1.94, 0.34, 1.94, 5, 0.09), plastic, 0.17);
    add(new RoundedBoxGeometry(1.78, 0.05, 1.78, 4, 0.025), new THREE.MeshStandardMaterial({ color: 0x1b1b1b, roughness: 0.42 }), 0.345);

    // Adesivo com o anel laranja e a marca de cima.
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const g = c.getContext('2d')!;
    g.translate(256, 256);
    g.strokeStyle = '#e8541c';
    g.lineWidth = 9;
    g.beginPath();
    g.arc(0, 0, 186, -Math.PI / 2 + 0.24, Math.PI * 1.5 - 0.24);
    g.stroke();
    g.fillStyle = '#e8541c';
    g.font = '40px "Russo One", sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('TOP', 0, -186);
    for (let i = 1; i < 4; i++) {
      g.save();
      g.rotate((i * Math.PI) / 2);
      g.beginPath();
      g.moveTo(0, -222);
      g.lineTo(13, -203);
      g.lineTo(-13, -203);
      g.fill();
      g.restore();
    }
    const decal = new THREE.CanvasTexture(c);
    decal.colorSpace = THREE.SRGBColorSpace;
    decal.anisotropy = 8;
    const sticker = add(new THREE.PlaneGeometry(1.74, 1.74), new THREE.MeshStandardMaterial({ map: decal, transparent: true, roughness: 0.4 }), 0.373);
    sticker.rotation.x = -Math.PI / 2;
    sticker.castShadow = false;

    add(new THREE.CylinderGeometry(0.175, 0.185, 0.03, 40), plastic, 0.375).position.set(BUTTON.x, 0.375, BUTTON.z);
    const cap = add(new THREE.CylinderGeometry(0.13, 0.14, 0.12, 40), new THREE.MeshPhysicalMaterial({ color: 0xd01208, roughness: 0.28, clearcoat: 0.6 }), 0.42);
    cap.position.set(BUTTON.x, 0.42, BUTTON.z);

    // Fole de borracha e haste sextavada, que inclinam juntos.
    const bellows: THREE.Vector2[] = [];
    for (let i = 0; i <= 60; i++) {
      const t = i / 60;
      bellows.push(new THREE.Vector2(0.46 - t * 0.3 + Math.cos(t * Math.PI * 8) * 0.018, t * 0.27));
    }
    add(new THREE.LatheGeometry(bellows, 48), rubber, 0, this.lever);
    const profile = [[0.13, 0.2], [0.105, 0.36], [0.1, 0.62], [0.118, 0.9], [0.15, 1.06], [0.16, 1.13], [0.145, 1.18], [0.1, 1.2], [0, 1.205]];
    const grip = new THREE.LatheGeometry(new THREE.SplineCurve(profile.map(([x, y]) => new THREE.Vector2(x, y))).getPoints(40).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y)), 36);
    const p = grip.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i), k = 1 - 0.07 * (0.5 - 0.5 * Math.cos(Math.atan2(z, x) * 6));
      p.setX(i, x * k);
      p.setZ(i, z * k);
    }
    grip.computeVertexNormals();
    add(grip, new THREE.MeshPhysicalMaterial({ color: 0x101010, roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4 }), 0, this.lever);
    this.lever.position.y = 0.37;
    this.scene.add(this.lever);
    return cap;
  }

  private resize(): void {
    const size = Math.max(1, Math.min(this.host.clientWidth, this.host.clientHeight));
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio || 1));
    this.renderer.setSize(size, size);
    this.dirty = true;
  }

  private box(): { x: number; y: number; size: number } {
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: r.width || 200 };
  }

  private down(e: PointerEvent, onBase: boolean): void {
    if (e.pointerType === 'mouse' && !onBase) return;
    if (!this.active()) return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const b = this.box();
    if (onBase) {
      const at = BUTTON.clone().project(this.camera);
      const bx = b.x + (at.x * b.size) / 2, by = b.y - (at.y * b.size) / 2;
      if (Math.hypot(e.clientX - bx, e.clientY - by) < Math.max(24, b.size * 0.12)) {
        this.held.set(e.pointerId, 'button');
        this.button = true;
        navigator.vibrate?.(12);
        return;
      }
    }
    if ([...this.held.values()].includes('stick')) return;
    this.held.set(e.pointerId, 'stick');
    this.origin = onBase ? { x: b.x, y: b.y } : { x: e.clientX, y: e.clientY };
    this.drag(e);
  }

  private move(e: PointerEvent): void {
    if (this.held.get(e.pointerId) === 'stick') this.drag(e);
  }

  private up(e: PointerEvent): void {
    const what = this.held.get(e.pointerId);
    this.held.delete(e.pointerId);
    if (what === 'button') this.button = false;
    else if (what === 'stick') {
      this.stick = null;
      this.goal = { x: 0, y: 0 };
    }
  }

  /** Quatro direções, como os contatos do original; perto da diagonal mantém a que já estava. */
  private drag(e: PointerEvent): void {
    const reach = Math.max(40, this.box().size * 0.3);
    const dx = e.clientX - this.origin.x, dy = e.clientY - this.origin.y, d = Math.hypot(dx, dy);
    const k = Math.min(1, d / reach) / Math.max(1, d);
    this.goal = { x: dx * k, y: dy * k };
    let next: Stick = null;
    if (d > reach * (this.stick ? 0.26 : 0.36)) {
      const wasSide = this.stick === 'left' || this.stick === 'right', wasLine = this.stick === 'up' || this.stick === 'down';
      const side = Math.abs(dx) > Math.abs(dy) * (wasSide ? 0.8 : wasLine ? 1.25 : 1);
      next = side ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down';
    }
    if (next && next !== this.stick) navigator.vibrate?.(8);
    this.stick = next;
  }

  release(): void {
    this.held.clear();
    this.stick = null;
    this.button = false;
    this.goal = { x: 0, y: 0 };
  }

  /** `echo` faz o manche acompanhar o teclado quando ninguém o segura. */
  render(dt: number, echo: Stick = null, echoButton = false): void {
    if (!this.host.clientWidth) return;
    let { x, y } = this.goal;
    if (![...this.held.values()].includes('stick') && echo) {
      x = echo === 'left' ? -1 : echo === 'right' ? 1 : 0;
      y = echo === 'up' ? -1 : echo === 'down' ? 1 : 0;
    }
    const k = 1 - Math.exp(-dt * 26), press = this.button || echoButton ? 1 : 0;
    const change = Math.abs(x - this.now.x) + Math.abs(y - this.now.y) + Math.abs(press - this.pressed);
    if (change < 0.002 && !this.dirty) return;
    this.dirty = false;
    this.now.x += (x - this.now.x) * k;
    this.now.y += (y - this.now.y) * k;
    this.pressed += (press - this.pressed) * k;
    this.lever.rotation.set(this.now.y * TILT, 0, -this.now.x * TILT);
    this.cap.position.y = 0.42 - this.pressed * 0.05;
    this.renderer.render(this.scene, this.camera);
  }
}
