import '@fontsource/russo-one/latin.css';
import '@fontsource/russo-one/latin-ext.css';
import './style.css';
import { audio } from './audio';
import { botSteer } from './core/bot';
import { LEVELS } from './core/levels';
import { deltaX } from './core/mazes';
import { READY_SECONDS, Sim, START_LIVES, type SimEvent, type Stick } from './core/sim';
import { GHOST_COLORS } from './gfx/actors';
import { LOOKS, woodUrl } from './gfx/materials';
import { View, type Quality } from './gfx/view';
import { Joystick } from './joystick';
import { Radar } from './radar';
import { isUnlocked, persist, save } from './storage';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const STEP = 1 / 60;
const KEYS: Record<string, Exclude<Stick, null>> = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down',
};

type Mode = 'menu' | 'play' | 'dialog';

let mode: Mode = 'menu';
let sim: Sim;
let clock = 0;
let endShown = false;
let bannerTime = 0;
let steps = 0;
const keys: string[] = [];
let lookKey = false;

audio.setMuted(save.muted);
const view = new View($('scene'));
view.setQuality(save.quality);
const radar = new Radar($<HTMLCanvasElement>('radar'));
const joystick = new Joystick($('stick'), view.canvas, () => mode === 'play');
document.documentElement.style.setProperty('--wood', `url(${woodUrl()})`);

// ---------------------------------------------------------------- tela

const touchQuery = matchMedia('(any-pointer: coarse)');
let touch = touchQuery.matches;

/**
 * Em pé, a tela vira um console: cena em cima e manche no painel de madeira embaixo.
 * Deitada, quadrada ou dobrável aberta, o manche fica por cima da cena, no canto.
 */
function layout(): void {
  const w = innerWidth, h = innerHeight, panel = touch && h > w * 1.2;
  document.body.classList.toggle('touch', touch);
  document.body.classList.toggle('panel', panel);
  const small = Math.min(w, h);
  const stick = panel ? Math.min(w * 0.54, h * 0.32, 330) : Math.max(130, Math.min(small * 0.46, 260));
  document.documentElement.style.setProperty('--stick', `${Math.round(stick)}px`);
  // No toque o mapa fica embaixo, do lado oposto ao manche.
  const map = panel ? Math.min(w - stick - 30, stick, 270) : Math.min(stick * 0.86, 220);
  document.documentElement.style.setProperty('--map', `${Math.round(map)}px`);
  document.documentElement.style.setProperty('--panel', panel ? `${Math.round(stick + 14)}px` : '0px');
  const box = $('scene').getBoundingClientRect();
  view.resize(Math.round(box.width), Math.round(box.height));
}

let pending = 0;
const relayout = (): void => {
  cancelAnimationFrame(pending);
  pending = requestAnimationFrame(layout);
};
addEventListener('resize', relayout);
addEventListener('orientationchange', relayout);
visualViewport?.addEventListener('resize', relayout);
addEventListener('pointerdown', (e) => {
  audio.unlock();
  if (e.pointerType === 'touch' && !touch) {
    touch = true;
    layout();
  }
}, true);

// ---------------------------------------------------------------- menus

type Choice = [label: string, action: () => void, extra?: string];

function screen(html: string, choices: Choice[], kind = ''): void {
  const box = $('menu');
  box.className = `open ${kind}`;
  box.innerHTML = `<div class="card">${html}<div class="choices"></div></div>`;
  const list = box.querySelector('.choices')!;
  for (const [label, action, extra] of choices) {
    const b = document.createElement('button');
    b.innerHTML = label;
    if (extra) b.className = extra;
    b.disabled = extra === 'locked';
    b.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      action();
    });
    list.append(b);
  }
  list.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
}

const closeScreen = (): void => {
  $('menu').className = '';
  $('menu').innerHTML = '';
};

function newDemo(): void {
  sim = new Sim(Math.floor(Math.random() * LEVELS.length), { score: 0, lives: 1 });
  view.load(sim);
}

function menu(): void {
  if (mode !== 'menu') newDemo();
  mode = 'menu';
  document.body.classList.remove('playing');
  joystick.release();
  banner('');
  const next = Math.min(LEVELS.length, save.unlocked) - 1;
  screen(`<h1><span>PAC</span>DOOM</h1>${save.best ? `<p class="best">RECORDE ${save.best}</p>` : ''}`, [
    [next === 0 ? 'JOGAR' : `CONTINUAR NA FASE ${next + 1}`, () => start(next), 'main'],
    ['ESCOLHER FASE', levels],
    ['COMO JOGAR', help],
    [`SOM: ${save.muted ? 'NÃO' : 'SIM'}`, () => { toggleSound(); menu(); }, 'half'],
    [`GRÁFICOS: ${save.quality.toUpperCase()}`, () => {
      const order: Quality[] = ['auto', 'alta', 'leve'];
      save.quality = order[(order.indexOf(save.quality) + 1) % order.length];
      persist();
      view.setQuality(save.quality);
      menu();
    }, 'half'],
  ], 'title');
}

function levels(): void {
  screen('<h2>ESCOLHA A FASE</h2>', [
    ...LEVELS.map((l, i): Choice => [`<b>${i + 1}</b><small>${l.name}</small>`, () => start(i), isUnlocked(i) ? 'tile' : 'locked']),
    ['VOLTAR', menu, 'wide'],
  ], 'grid');
}

function help(): void {
  screen(`<h2>COMO JOGAR</h2>
    <p>Coma todas as bolinhas do labirinto. ${touch
      ? 'Arraste o manche com o dedo: para os lados vira na próxima esquina, para baixo dá meia-volta. O botão vermelho olha para trás.'
      : 'Setas ou <b>A</b> <b>D</b> viram na próxima esquina, <b>↓</b> ou <b>S</b> dá meia-volta e <b>Espaço</b> olha para trás. <b>P</b> pausa e <b>M</b> corta o som.'}</p>
    <p>As bolas grandes deixam os fantasmas azuis: engula-os em sequência por 200, 400, 800 e 1600 pontos. A cereja aparece três vezes por fase, embaixo da casa dos fantasmas.</p>
    <p class="who">${['caça você', 'arma emboscada', 'cerca', 'vacila'].map((t, i) => `<span><i style="--c:#${GHOST_COLORS[i].toString(16).padStart(6, '0')}"></i>${t}</span>`).join('')}</p>`,
  [['VOLTAR', menu]]);
}

function toggleSound(): void {
  save.muted = !save.muted;
  audio.setMuted(save.muted);
  persist();
}

// ---------------------------------------------------------------- partida

function start(level: number, carry?: { score: number; lives: number }): void {
  sim = new Sim(level, carry ?? { score: 0, lives: START_LIVES });
  view.load(sim);
  mode = 'play';
  endShown = false;
  keys.length = 0;
  joystick.release();
  closeScreen();
  document.body.classList.add('playing');
  layout();
  announceReady();
  audio.ready();
}

function announceReady(): void {
  banner(`FASE ${sim.level + 1}<small>${sim.def.name}</small>`, READY_SECONDS);
}

function banner(html: string, seconds = 0, kind = ''): void {
  $('banner').innerHTML = html;
  $('banner').className = html ? `on ${kind}` : '';
  bannerTime = seconds;
}

function pause(): void {
  if (mode !== 'play' || sim.status === 'over' || sim.status === 'clear') return;
  mode = 'dialog';
  joystick.release();
  keys.length = 0;
  screen(`<h2>PAUSA</h2><p>FASE ${sim.level + 1}: ${sim.def.name}</p>`, [
    ['CONTINUAR', resume, 'main'],
    ['RECOMEÇAR', () => start(sim.level)],
    [`SOM: ${save.muted ? 'NÃO' : 'SIM'}`, () => { toggleSound(); mode = 'play'; pause(); }],
    ['SAIR', menu],
  ]);
}

function resume(): void {
  closeScreen();
  mode = 'play';
}

function finish(): void {
  endShown = true;
  mode = 'dialog';
  const record = sim.score > save.best;
  save.best = Math.max(save.best, sim.score);
  const won = sim.status === 'clear', last = sim.level === LEVELS.length - 1;
  if (won) save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, sim.level + 2));
  persist();
  const score = `<p class="score">${sim.score}<small>${record ? 'NOVO RECORDE' : 'PONTOS'}</small></p>`;
  const carry = { score: sim.score, lives: sim.lives }, level = sim.level;
  if (!won) screen(`<h2 class="bad">FIM DE JOGO</h2>${score}`, [['TENTAR DE NOVO', () => start(level), 'main'], ['MENU', menu]]);
  else if (last) screen(`<h2>VOCÊ VENCEU!</h2><p>OS DEZ LABIRINTOS ESTÃO VAZIOS.</p>${score}`, [['MENU', menu, 'main']]);
  else screen(`<h2>FASE LIMPA</h2>${score}`, [['PRÓXIMA FASE', () => start(level + 1, carry), 'main'], ['MENU', menu]]);
}

function handle(e: SimEvent): void {
  const p = sim.playerPosition();
  switch (e.type) {
    case 'dot': audio.dot(); break;
    case 'power': audio.power(); view.bump(0.6); view.burst(p.x, p.y, 0xffa040); break;
    case 'ghost': audio.ghost(); view.bump(0.8); view.burst(p.x, p.y, 0x5070ff); navigator.vibrate?.(40); break;
    case 'cherryShown': audio.cherryShown(); banner('CEREJA!<small>EMBAIXO DA CASA DOS FANTASMAS</small>', 2, 'low'); break;
    case 'cherry': audio.cherry(); view.burst(p.x, p.y, 0xff2030); break;
    case 'life': audio.life(); banner('VIDA EXTRA!', 2, 'low'); break;
    case 'go': banner(''); break;
    case 'death': audio.death(); view.bump(1.6); navigator.vibrate?.([90, 60, 200]); break;
    case 'clear': audio.clear(); break;
    case 'turn': case 'over': break;
  }
}

/** Avisa de que lado vem o fantasma perigoso mais próximo. */
function senses(): void {
  let near = 99, side = 0, behind = false, color = '';
  const p = sim.playerPosition(), fx = Math.sin(sim.yaw), fy = -Math.cos(sim.yaw);
  for (const g of sim.ghosts) {
    if (!sim.isDangerous(g) || g.mode === 'house') continue;
    const d = sim.distanceTo(g);
    if (d >= near) continue;
    const q = sim.ghostPosition(g), dx = deltaX(p.x, q.x), dy = q.y - p.y;
    near = d;
    side = (dx * -fy + dy * fx) / Math.max(0.5, d);
    behind = dx * fx + dy * fy < d * 0.35;
    color = `#${GHOST_COLORS[g.id].toString(16).padStart(6, '0')}`;
  }
  const playing = mode === 'play' && sim.status === 'playing';
  audio.presence(mode === 'play', playing ? Math.max(0, 1 - near / 7) : 0, side, playing && sim.fright > 0);
  const alarm = $('alarm'), on = playing && near < 5 && behind;
  alarm.style.opacity = on ? String(Math.min(1, (5 - near) / 3)) : '0';
  if (on) {
    alarm.style.setProperty('--c', color);
    alarm.dataset.side = Math.abs(side) < 0.5 ? 'back' : side < 0 ? 'left' : 'right';
  }
}

let shown = '';
function hud(): void {
  const left = sim.maze.total - sim.eaten;
  const state = [sim.score, sim.lives, sim.level, left, sim.cherries].join();
  if (state !== shown) {
    shown = state;
    $('score').textContent = String(sim.score).padStart(6, '0');
    $('lives').innerHTML = '<i class="life"></i>'.repeat(Math.max(0, Math.min(6, sim.lives)));
    $('left').textContent = String(left);
    $('cherries').textContent = String(sim.cherries);
  }
  const f = sim.fright > 0 && sim.status === 'playing' ? sim.fright / sim.def.fright : 0;
  $('fright').style.transform = `scaleX(${f})`;
  $('fright').parentElement!.style.opacity = f ? '1' : '0';
}

// ---------------------------------------------------------------- entrada

addEventListener('keydown', (e) => {
  audio.unlock();
  if (mode === 'play') {
    if (KEYS[e.code]) {
      e.preventDefault();
      if (!keys.includes(e.code)) keys.push(e.code);
    } else if (e.code === 'Space' || e.code === 'ShiftLeft') {
      e.preventDefault();
      lookKey = true;
    } else if (e.code === 'Escape' || e.code === 'KeyP') pause();
  } else if (e.code === 'Escape' || (e.code === 'KeyP' && mode === 'dialog')) {
    if (mode === 'menu') menu();
    else if (!endShown) resume();
  } else if (KEYS[e.code]) {
    // Setas passeiam pelos botões do menu.
    const list = [...document.querySelectorAll<HTMLButtonElement>('#menu button:not(:disabled)')];
    const i = list.indexOf(document.activeElement as HTMLButtonElement), back = KEYS[e.code] === 'up' || KEYS[e.code] === 'left';
    list[(i + (back ? -1 : 1) + list.length) % list.length]?.focus();
    e.preventDefault();
  }
  if (e.code === 'KeyM' && !e.repeat) toggleSound();
});
addEventListener('keyup', (e) => {
  const i = keys.indexOf(e.code);
  if (i >= 0) keys.splice(i, 1);
  if (e.code === 'Space' || e.code === 'ShiftLeft') lookKey = false;
});
addEventListener('blur', () => { keys.length = 0; lookKey = false; });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
document.addEventListener('contextmenu', (e) => e.preventDefault());
$('pause').addEventListener('click', pause);

// ---------------------------------------------------------------- quadro a quadro

function advance(dt: number, stick: Stick): void {
  // Passos curtos e fixos mantêm as regras iguais em telas de 30, 60 ou 144 Hz.
  const n = Math.max(1, Math.ceil(dt / STEP - 0.01));
  for (let i = 0; i < n; i++) {
    if (mode === 'menu') botSteer(sim);
    const before = sim.status;
    sim.step(dt / n, stick);
    if (mode === 'play' && before === 'dying' && sim.status === 'ready') banner('PREPARE-SE', READY_SECONDS);
  }
}

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, Math.max(0.001, (now - last) / 1000));
  last = now;
  const keyStick = keys.length ? KEYS[keys[keys.length - 1]] : null;
  const look = lookKey || joystick.button;
  if (mode !== 'dialog') {
    clock += dt;
    advance(dt, mode === 'play' ? joystick.stick ?? keyStick : null);
  }
  if (mode === 'menu') {
    sim.events.length = 0;
    if (sim.status === 'over' || (sim.status === 'clear' && sim.time > 2)) newDemo();
  } else {
    for (const e of sim.events) handle(e);
    sim.events.length = 0;
    if (mode === 'play') {
      if (sim.status === 'clear' || sim.status === 'over') sim.time += sim.status === 'over' ? dt : 0;
      if (!endShown && ((sim.status === 'clear' && sim.time > 2.2) || (sim.status === 'over' && sim.time > 0.4))) finish();
      const s = Math.floor(sim.walked * 1.72);
      if (s !== steps && sim.status === 'playing') audio.step();
      steps = s;
      bannerTime -= dt;
      if (bannerTime <= 0 && $('banner').className) banner('');
    }
  }
  view.render(dt, clock, mode === 'play' && look && sim.status === 'playing');
  if (mode !== 'menu') {
    hud();
    radar.draw(sim, clock, `#${LOOKS[sim.def.theme].neon.toString(16).padStart(6, '0')}`);
    joystick.render(dt, keyStick, lookKey);
  }
  senses();
}

newDemo();
layout();
menu();
$('loading').remove();
requestAnimationFrame(frame);
if (new URLSearchParams(location.search).has('teste')) Object.assign(window, { pacdoom: { get sim() { return sim; }, view, start, joystick } });
