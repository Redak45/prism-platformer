/*
 * PRISM — moteur du jeu (Canvas 2D, sans dépendance)
 */
(() => {
  'use strict';

  const LEVELS = window.PRISM_LEVELS;
  const Sound = window.PrismAudio;

  // ------------------------------------------------------------------
  // Réglages
  // ------------------------------------------------------------------
  const T = 32;              // taille d'une tuile en pixels
  const VIEW_H = 576;        // hauteur visible (en pixels "monde")
  const PW = 22, PH = 22;    // hitbox du joueur

  const PHYS = {
    gravity: 2000,
    maxFall: 900,
    run: 265,
    accGround: 2600,
    accAir: 1800,
    friction: 3000,
    jump: 680,
    doubleJump: 600,
    wallJumpX: 310,
    wallJumpY: 630,
    wallSlide: 110,
    wallLock: 0.14,
    coyote: 0.1,
    buffer: 0.12,
    bounce: 1150,
  };

  // ------------------------------------------------------------------
  // Utilitaires
  // ------------------------------------------------------------------
  const $ = (s) => document.querySelector(s);
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);

  function mulberry32(seed) {
    return () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const n = parseInt(hex.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  const rgba = (hex, a) => { const [r, g, b] = hexToRgb(hex); return `rgba(${r},${g},${b},${a})`; };
  function mix(h1, h2, t) {
    const a = hexToRgb(h1), b = hexToRgb(h2);
    return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
  }

  function fmtTime(s) {
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const cs = Math.floor((s * 100) % 100);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
  }

  // ------------------------------------------------------------------
  // Sauvegarde (localStorage)
  // ------------------------------------------------------------------
  const SAVE_KEY = 'prism-save-v1';
  let save = { unlocked: 1, best: {} };
  try { save = Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* ignore */ }
  const persist = () => localStorage.setItem(SAVE_KEY, JSON.stringify(save));

  // ------------------------------------------------------------------
  // Canvas & redimensionnement
  // ------------------------------------------------------------------
  const canvas = $('#game');
  const ctx = canvas.getContext('2d');
  let dpr = 1, scale = 1, viewW = 1024, viewH = VIEW_H;

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth, h = window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    scale = Math.min(h / VIEW_H, w / 640);
    viewW = w / scale;
    viewH = h / scale;
  }
  window.addEventListener('resize', resize);
  resize();

  // ------------------------------------------------------------------
  // Entrées : clavier, tactile, manette
  // ------------------------------------------------------------------
  const input = { left: false, right: false, jump: false, down: false };
  let jumpQueued = false;
  let jumpReleased = false;

  const KEYMAP = {
    ArrowLeft: 'left', KeyA: 'left', // KeyA = touche Q en AZERTY
    ArrowRight: 'right', KeyD: 'right',
    ArrowUp: 'jump', KeyW: 'jump', Space: 'jump', // KeyW = touche Z en AZERTY
    ArrowDown: 'down', KeyS: 'down',
  };

  function press(action) {
    if (action === 'jump' && !input.jump) jumpQueued = true;
    input[action] = true;
  }
  function release(action) {
    if (action === 'jump' && input.jump) jumpReleased = true;
    input[action] = false;
  }

  window.addEventListener('keydown', (e) => {
    Sound.unlock();
    const action = KEYMAP[e.code];
    if (state === 'play' && action) {
      e.preventDefault();
      if (!e.repeat) press(action);
      return;
    }
    if (e.repeat) return;
    switch (e.code) {
      case 'Escape':
      case 'KeyP':
        if (state === 'play') pause();
        else if (state === 'paused') resume();
        else if (state === 'levels' || state === 'controls') goTitle();
        break;
      case 'KeyR':
        if (state === 'play' || state === 'paused' || state === 'complete') restartLevel();
        break;
      case 'KeyM': toggleSfx(); break;
      case 'KeyN': toggleMusic(); break;
      case 'Enter':
        if (state === 'title' && document.activeElement === document.body) { e.preventDefault(); startGame(); }
        else if (state === 'complete' && document.activeElement === document.body) { e.preventDefault(); nextLevel(); }
        break;
    }
  });
  window.addEventListener('keyup', (e) => {
    const action = KEYMAP[e.code];
    if (action) release(action);
  });
  window.addEventListener('blur', () => {
    ['left', 'right', 'jump', 'down'].forEach(release);
    if (state === 'play') pause();
  });

  // Tactile
  const touchEl = $('#touch');
  const isTouch = window.matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  touchEl.querySelectorAll('button').forEach((b) => {
    const action = b.dataset.key;
    const on = (e) => { e.preventDefault(); Sound.unlock(); b.classList.add('pressed'); press(action); };
    const off = (e) => { e.preventDefault(); b.classList.remove('pressed'); release(action); };
    b.addEventListener('pointerdown', on);
    b.addEventListener('pointerup', off);
    b.addEventListener('pointercancel', off);
    b.addEventListener('pointerleave', off);
  });

  // Manette
  const pad = { left: false, right: false, jump: false, down: false, start: false };
  function pollGamepad() {
    const gps = navigator.getGamepads ? navigator.getGamepads() : [];
    const gp = gps && Array.from(gps).find(Boolean);
    if (!gp) return;
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const b = (i) => gp.buttons[i] && gp.buttons[i].pressed;
    const now = {
      left: ax < -0.4 || b(14),
      right: ax > 0.4 || b(15),
      down: ay > 0.6 || b(13),
      jump: b(0) || b(1),
      start: b(9),
    };
    for (const k of ['left', 'right', 'down', 'jump']) {
      if (now[k] && !pad[k]) press(k);
      if (!now[k] && pad[k]) release(k);
    }
    if (now.start && !pad.start) {
      if (state === 'play') pause();
      else if (state === 'paused') resume();
      else if (state === 'title') startGame();
      else if (state === 'complete') nextLevel();
    }
    if (now.jump && !pad.jump && state === 'title') startGame();
    Object.assign(pad, now);
  }

  // ------------------------------------------------------------------
  // État du jeu
  // ------------------------------------------------------------------
  let state = 'title';      // title | levels | controls | play | paused | complete | end
  let level = null;         // niveau chargé
  let player = null;
  let particles = [];
  let cam = { x: 0, y: 0, look: 0 };
  let shake = 0;
  let worldTime = 0;
  let stats = { time: 0, deaths: 0, gems: 0 };
  let completeTimer = 0;

  function loadLevel(index) {
    const def = LEVELS[index];
    const H = def.map.length;
    const W = Math.max(...def.map.map((r) => r.length));
    const grid = def.map.map((r) => r.padEnd(W, '.').split(''));

    const L = {
      index, def, W, H,
      grid,
      theme: def.theme,
      gems: [], checkpoints: [], pads: [], goal: null, start: { x: 2 * T, y: 0 },
      signs: def.signs || [],
      movers: (def.movers || []).map((m) => ({
        x0: m.x * T, y0: m.y * T, dx: m.dx * T, dy: m.dy * T,
        w: m.w * T, h: 12, period: m.period,
        x: m.x * T, y: m.y * T, px: m.x * T, py: m.y * T, t: 0,
      })),
    };

    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const ch = grid[r][c];
        if (ch === 'P') { L.start = { x: c * T + (T - PW) / 2, y: r * T + T - PH }; grid[r][c] = '.'; }
        else if (ch === 'o') { L.gems.push({ x: c * T + T / 2, y: r * T + T / 2, taken: false, phase: Math.random() * 6 }); grid[r][c] = '.'; }
        else if (ch === 'C') { L.checkpoints.push({ c, r, x: c * T, y: r * T, active: false, wave: 0 }); grid[r][c] = '.'; }
        else if (ch === 'G') { L.goal = { x: c * T + T / 2, y: r * T + T / 2 - 10 }; grid[r][c] = '.'; }
        else if (ch === 'B') { L.pads.push({ x: c * T, y: r * T, squash: 0 }); grid[r][c] = '.'; }
      }
    }
    L.pxW = W * T;
    L.pxH = H * T;
    L.bg = makeBackground(index, L);
    return L;
  }

  function makePlayer(x, y) {
    return {
      x, y, w: PW, h: PH, vx: 0, vy: 0,
      onGround: false, wasGround: false, groundedOn: null,
      coyote: 0, jumpBuf: 0, airJumps: 1, canCut: false,
      wallDir: 0, wallLock: 0, sliding: false,
      facing: 1, sx: 1, sy: 1, spin: 0, spinDir: 1,
      blink: 0, nextBlink: 2 + Math.random() * 3,
      trail: [], dead: false, deadTimer: 0, dropTimer: 0,
      spawnFx: 0.5, warp: 0,
    };
  }

  function startLevel(index) {
    level = loadLevel(index);
    level.respawn = { ...level.start };
    player = makePlayer(level.start.x, level.start.y);
    particles = [];
    stats = { time: 0, deaths: 0, gems: 0 };
    completeTimer = 0;
    snapCamera();
    updateHud(true);
    showBanner();
  }

  // ------------------------------------------------------------------
  // Collisions avec la grille
  // ------------------------------------------------------------------
  function tileAt(c, r) {
    if (c < 0 || c >= level.W) return '#';
    if (r < 0 || r >= level.H) return '.';
    return level.grid[r][c];
  }
  const isSolid = (c, r) => tileAt(c, r) === '#';

  function moveX(p, dx) {
    p.x += dx;
    let hit = 0;
    const r0 = Math.floor(p.y / T), r1 = Math.floor((p.y + p.h - 0.01) / T);
    if (dx > 0) {
      const c = Math.floor((p.x + p.w - 0.01) / T);
      for (let r = r0; r <= r1; r++) if (isSolid(c, r)) { p.x = c * T - p.w; hit = 1; break; }
    } else if (dx < 0) {
      const c = Math.floor(p.x / T);
      for (let r = r0; r <= r1; r++) if (isSolid(c, r)) { p.x = (c + 1) * T; hit = -1; break; }
    }
    if (hit) p.vx = 0;
    return hit;
  }

  function moveY(p, dy) {
    const prevBottom = p.y + p.h;
    p.y += dy;
    const c0 = Math.floor(p.x / T), c1 = Math.floor((p.x + p.w - 0.01) / T);
    if (dy > 0) {
      const r = Math.floor((p.y + p.h - 0.01) / T);
      for (let c = c0; c <= c1; c++) {
        const t = tileAt(c, r);
        const oneWay = t === '=' && p.dropTimer <= 0 && prevBottom <= r * T + 0.5;
        if (t === '#' || oneWay) {
          p.y = r * T - p.h; p.vy = 0; p.onGround = true;
          return;
        }
      }
      // plateformes mobiles (solides par le dessus uniquement)
      if (p.dropTimer <= 0) {
        for (const m of level.movers) {
          if (p.x + p.w > m.x + 1 && p.x < m.x + m.w - 1 &&
              prevBottom <= Math.max(m.y, m.py) + 1 && p.y + p.h >= m.y) {
            p.y = m.y - p.h; p.vy = 0; p.onGround = true; p.groundedOn = m;
            return;
          }
        }
      }
    } else if (dy < 0) {
      const r = Math.floor(p.y / T);
      for (let c = c0; c <= c1; c++) {
        if (isSolid(c, r)) { p.y = (r + 1) * T; p.vy = 0; p.canCut = false; return; }
      }
    }
  }

  function wallContact(p) {
    const r0 = Math.floor((p.y + 2) / T), r1 = Math.floor((p.y + p.h - 2) / T);
    const cl = Math.floor((p.x - 1) / T), cr = Math.floor((p.x + p.w + 1) / T);
    for (let r = r0; r <= r1; r++) {
      if (isSolid(cl, r) && cl >= 0) return -1;
      if (isSolid(cr, r) && cr < level.W) return 1;
    }
    return 0;
  }

  const overlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;

  function touchesHazard(p) {
    const x = p.x + 2, y = p.y + 2, w = p.w - 4, h = p.h - 3;
    const c0 = Math.floor(x / T), c1 = Math.floor((x + w) / T);
    const r0 = Math.floor(y / T), r1 = Math.floor((y + h) / T);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const t = tileAt(c, r);
        if (t === '^' && overlap(x, y, w, h, c * T + 6, r * T + 14, T - 12, T - 14)) return true;
        if (t === 'v' && overlap(x, y, w, h, c * T + 6, r * T, T - 12, T - 14)) return true;
      }
    }
    return false;
  }

  // ------------------------------------------------------------------
  // Particules & effets
  // ------------------------------------------------------------------
  function burst(x, y, n, opts = {}) {
    const { colors = ['#ffffff'], speed = 200, life = 0.6, size = 4, grav = 600, spread = Math.PI * 2, angle = 0, shape = 'sq' } = opts;
    for (let i = 0; i < n; i++) {
      const a = angle + (Math.random() - 0.5) * spread;
      const s = speed * (0.3 + Math.random() * 0.7);
      particles.push({
        x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s,
        life: life * (0.6 + Math.random() * 0.4), max: life,
        size: size * (0.6 + Math.random() * 0.6), color: colors[(Math.random() * colors.length) | 0],
        grav, rot: Math.random() * 6, vr: rand(-8, 8), shape,
      });
    }
    if (particles.length > 600) particles.splice(0, particles.length - 600);
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.life -= dt;
      if (q.life <= 0) { particles.splice(i, 1); continue; }
      q.vy += q.grav * dt;
      q.vx *= 1 - 1.5 * dt;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.rot += q.vr * dt;
    }
  }

  // ------------------------------------------------------------------
  // Logique joueur
  // ------------------------------------------------------------------
  function killPlayer() {
    const p = player;
    if (p.dead) return;
    p.dead = true;
    p.deadTimer = 0.75;
    stats.deaths++;
    shake = 14;
    Sound.play('death');
    burst(p.x + p.w / 2, p.y + p.h / 2, 36, { colors: ['#ffffff', level.theme.a, level.theme.b], speed: 420, life: 0.8, size: 6, grav: 900 });
    updateHud();
  }

  function respawn() {
    const p = player;
    const r = level.respawn;
    Object.assign(p, makePlayer(r.x, r.y));
    burst(p.x + p.w / 2, p.y + p.h / 2, 18, { colors: [level.theme.a, '#ffffff'], speed: 160, life: 0.5, grav: 0 });
  }

  function doJump(p, vy, kind) {
    p.vy = -vy;
    p.onGround = false;
    p.groundedOn = null;
    p.coyote = 0;
    p.jumpBuf = 0;
    p.canCut = true;
    p.sx = 0.7; p.sy = 1.35;
    const cx = p.x + p.w / 2, by = p.y + p.h;
    if (kind === 'double') {
      p.spin = 1; p.spinDir = p.facing;
      Sound.play('doubleJump');
      burst(cx, by, 14, { colors: [level.theme.a, '#ffffff'], speed: 220, life: 0.45, grav: 200, angle: Math.PI / 2, spread: 2.2, shape: 'ring' });
    } else if (kind === 'wall') {
      Sound.play('wallJump');
      burst(p.wallDir > 0 ? p.x + p.w : p.x, p.y + p.h / 2, 10, { colors: ['#ffffff', level.theme.a], speed: 180, life: 0.4, angle: p.wallDir > 0 ? Math.PI : 0, spread: 1.6 });
    } else {
      Sound.play('jump');
      burst(cx, by, 8, { colors: ['rgba(255,255,255,0.8)'], speed: 120, life: 0.35, grav: -100, angle: -Math.PI / 2, spread: 2.5, size: 3 });
    }
  }

  function updatePlayer(dt) {
    const p = player;

    if (p.dead) {
      p.deadTimer -= dt;
      if (p.deadTimer <= 0) respawn();
      return;
    }
    if (state === 'complete') {
      // aspiré par le portail
      p.warp = Math.min(1, p.warp + dt * 2.2);
      p.x = lerp(p.x, level.goal.x - p.w / 2, 0.12);
      p.y = lerp(p.y, level.goal.y - p.h / 2, 0.12);
      return;
    }

    // transporté par une plateforme mobile
    if (p.groundedOn) {
      const m = p.groundedOn;
      moveX(p, m.x - m.px);
      p.y = m.y - p.h;
    }

    const dir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (dir) p.facing = dir;

    p.dropTimer = Math.max(0, p.dropTimer - dt);
    p.wallLock = Math.max(0, p.wallLock - dt);
    p.spawnFx = Math.max(0, p.spawnFx - dt);

    // traverser une plateforme fine
    if (input.down && p.onGround && !p.groundedOn) {
      const c0 = Math.floor(p.x / T), c1 = Math.floor((p.x + p.w - 0.01) / T);
      const r = Math.floor((p.y + p.h + 1) / T);
      let oneWayOnly = true;
      for (let c = c0; c <= c1; c++) if (tileAt(c, r) === '#') oneWayOnly = false;
      if (oneWayOnly) { p.dropTimer = 0.2; p.onGround = false; }
    } else if (input.down && p.groundedOn) {
      p.dropTimer = 0.2; p.onGround = false; p.groundedOn = null;
    }

    // déplacement horizontal
    const target = dir * PHYS.run;
    let acc = p.onGround ? (dir ? PHYS.accGround : PHYS.friction) : PHYS.accAir;
    if (p.wallLock > 0) acc *= 0.15;
    if (p.vx < target) p.vx = Math.min(target, p.vx + acc * dt);
    else if (p.vx > target) p.vx = Math.max(target, p.vx - acc * dt);

    // sauts
    if (jumpQueued) { p.jumpBuf = PHYS.buffer; jumpQueued = false; }
    if (jumpReleased) {
      if (p.canCut && p.vy < 0) p.vy *= 0.45;
      p.canCut = false;
      jumpReleased = false;
    }
    p.coyote = p.onGround ? PHYS.coyote : p.coyote - dt;
    p.jumpBuf -= dt;

    if (p.jumpBuf > 0) {
      if (p.coyote > 0) {
        doJump(p, PHYS.jump, 'ground');
      } else if (p.wallDir !== 0) {
        p.vx = -p.wallDir * PHYS.wallJumpX;
        p.facing = -p.wallDir;
        p.wallLock = PHYS.wallLock;
        doJump(p, PHYS.wallJumpY, 'wall');
        p.canCut = false; // hauteur constante : les sauts muraux restent faciles à enchaîner
        p.airJumps = 1;
      } else if (p.airJumps > 0) {
        p.airJumps--;
        doJump(p, PHYS.doubleJump, 'double');
      }
    }

    // gravité + glissade murale
    p.vy += PHYS.gravity * dt;
    p.sliding = p.wallDir !== 0 && !p.onGround && p.vy > 0 && dir === p.wallDir;
    p.vy = Math.min(p.vy, p.sliding ? PHYS.wallSlide : PHYS.maxFall);
    if (p.sliding && Math.random() < dt * 30) {
      burst(p.wallDir > 0 ? p.x + p.w : p.x, p.y + p.h * 0.8, 1, { colors: ['rgba(255,255,255,0.7)'], speed: 40, life: 0.3, grav: -50, size: 2.5 });
    }

    // intégration
    p.wasGround = p.onGround;
    const fallSpeed = p.vy;
    p.onGround = false;
    p.groundedOn = null;
    moveX(p, p.vx * dt);
    moveY(p, p.vy * dt);
    p.wallDir = p.onGround ? 0 : wallContact(p);

    if (p.onGround) {
      p.airJumps = 1;
      if (!p.wasGround && fallSpeed > 250) {
        const k = Math.min(1, fallSpeed / 900);
        p.sx = 1 + 0.45 * k; p.sy = 1 - 0.4 * k;
        burst(p.x + p.w / 2, p.y + p.h, 6 + 8 * k, { colors: ['rgba(255,255,255,0.7)'], speed: 150 * k + 60, life: 0.35, grav: 200, angle: -Math.PI / 2, spread: 3, size: 3 });
        Sound.play('land');
      }
    }

    // retour élastique de la déformation
    p.sx = lerp(p.sx, 1, 1 - Math.exp(-dt * 14));
    p.sy = lerp(p.sy, 1, 1 - Math.exp(-dt * 14));
    if (p.spin > 0) p.spin = Math.max(0, p.spin - dt / 0.38);

    // traînée
    const speed = Math.hypot(p.vx, p.vy);
    p.trail.push({ x: p.x, y: p.y, a: speed > 300 ? 1 : 0.35 });
    if (p.trail.length > 8) p.trail.shift();

    // clignement des yeux
    p.nextBlink -= dt;
    if (p.nextBlink <= 0) { p.blink = 0.12; p.nextBlink = 2 + Math.random() * 4; }
    p.blink = Math.max(0, p.blink - dt);

    interact(p);
  }

  function interact(p) {
    const cx = p.x + p.w / 2, cy = p.y + p.h / 2;

    // pics & chute
    if (touchesHazard(p) || p.y > level.pxH + 80) { killPlayer(); return; }

    // trampolines
    for (const pad of level.pads) {
      if (p.vy >= 0 && overlap(p.x, p.y, p.w, p.h, pad.x + 3, pad.y + T - 12, T - 6, 12)) {
        p.vy = -PHYS.bounce;
        p.onGround = false;
        p.airJumps = 1;
        p.canCut = false;
        p.sx = 0.6; p.sy = 1.5;
        pad.squash = 1;
        shake = Math.max(shake, 5);
        Sound.play('bounce');
        burst(pad.x + T / 2, pad.y + T - 8, 16, { colors: [level.theme.b, level.theme.a, '#ffffff'], speed: 260, life: 0.5, angle: -Math.PI / 2, spread: 1.6 });
      }
    }

    // cristaux
    for (const g of level.gems) {
      if (!g.taken && Math.abs(g.x - cx) < 20 && Math.abs(g.y - cy) < 22) {
        g.taken = true;
        stats.gems++;
        Sound.play('gem');
        burst(g.x, g.y, 14, { colors: ['#ffd166', '#ffffff', '#ffe9a8'], speed: 200, life: 0.5, grav: 0, shape: 'diamond' });
        updateHud();
      }
    }

    // points de contrôle
    for (const cp of level.checkpoints) {
      if (!cp.active && overlap(p.x, p.y, p.w, p.h, cp.x + 4, cp.y - T, T - 8, T * 2)) {
        level.checkpoints.forEach((o) => { o.active = false; });
        cp.active = true;
        cp.wave = 1;
        level.respawn = { x: cp.x + (T - PW) / 2, y: cp.y + T - PH };
        Sound.play('checkpoint');
        burst(cp.x + T / 2, cp.y, 20, { colors: ['#4ade80', '#ffffff', level.theme.a], speed: 240, life: 0.7, angle: -Math.PI / 2, spread: 2 });
      }
    }

    // portail
    const g = level.goal;
    if (g && Math.hypot(g.x - cx, g.y - cy) < 26) completeLevel();
  }

  function updateMovers(dt) {
    for (const m of level.movers) {
      m.px = m.x; m.py = m.y;
      m.t += dt;
      const k = (1 - Math.cos((m.t / m.period) * Math.PI * 2)) / 2;
      m.x = m.x0 + m.dx * k;
      m.y = m.y0 + m.dy * k;
    }
  }

  // ------------------------------------------------------------------
  // Caméra
  // ------------------------------------------------------------------
  function cameraTarget() {
    const p = player;
    let tx = p.x + p.w / 2 - viewW / 2 + cam.look;
    let ty = p.y + p.h / 2 - viewH / 2 - 30;
    if (level.pxW <= viewW) tx = (level.pxW - viewW) / 2;
    else tx = clamp(tx, 0, level.pxW - viewW);
    if (level.pxH <= viewH) ty = (level.pxH - viewH) / 2;
    else ty = clamp(ty, 0, level.pxH - viewH);
    return { tx, ty };
  }
  function snapCamera() {
    cam.look = 0;
    const { tx, ty } = cameraTarget();
    cam.x = tx; cam.y = ty;
  }
  function updateCamera(dt) {
    cam.look = lerp(cam.look, player.facing * 50, 1 - Math.exp(-dt * 2));
    const { tx, ty } = cameraTarget();
    cam.x = lerp(cam.x, tx, 1 - Math.exp(-dt * 7));
    cam.y = lerp(cam.y, ty, 1 - Math.exp(-dt * 6));
    shake = Math.max(0, shake - dt * 40);
  }

  // ------------------------------------------------------------------
  // Boucle principale
  // ------------------------------------------------------------------
  let last = performance.now();
  let hudTick = 0;

  function frame(now) {
    let dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    pollGamepad();

    if (level) {
      if (state === 'play' || state === 'complete') {
        const steps = Math.max(1, Math.ceil(dt * 120));
        const h = dt / steps;
        for (let i = 0; i < steps; i++) step(h);
        hudTick += dt;
        if (hudTick > 0.05) { hudTick = 0; $('#hud-time').textContent = fmtTime(stats.time); }
      } else if (state === 'title' || state === 'levels' || state === 'controls' || state === 'end') {
        attract(dt);
      }
      worldTime += dt;
      render();
    }
    requestAnimationFrame(frame);
  }

  function step(dt) {
    if (state === 'play' && !player.dead) stats.time += dt;
    updateMovers(dt);
    updatePlayer(dt);
    updateParticles(dt);
    for (const pad of level.pads) pad.squash = Math.max(0, pad.squash - dt * 4);
    for (const cp of level.checkpoints) cp.wave = Math.max(0, cp.wave - dt * 1.5);
    updateCamera(dt);
    if (state === 'complete') {
      completeTimer -= dt;
      if (completeTimer <= 0 && !$('#screen-complete').classList.contains('active')) showComplete();
    }
  }

  // Mode "démo" derrière le menu : la caméra survole le niveau.
  function attract(dt) {
    updateMovers(dt);
    updateParticles(dt);
    const span = Math.max(0, level.pxW - viewW);
    cam.x = span * (0.5 - 0.5 * Math.cos(worldTime * 0.05));
    cam.y = Math.max(0, level.pxH - viewH) * (0.5 + 0.5 * Math.cos(worldTime * 0.07));
    if (level.pxH <= viewH) cam.y = (level.pxH - viewH) / 2;
  }

  // ------------------------------------------------------------------
  // Rendu
  // ------------------------------------------------------------------
  function makeBackground(seed, L) {
    const rnd = mulberry32(seed * 977 + 13);
    const stars = Array.from({ length: 140 }, () => ({ x: rnd() * 1600, y: rnd() * 900, s: rnd() * 1.6 + 0.3, tw: rnd() * 6 }));
    const shapes = Array.from({ length: 12 }, () => ({
      x: rnd() * 2400, y: rnd() * 700, r: 30 + rnd() * 90,
      sides: [0, 3, 4, 6][(rnd() * 4) | 0], rot: rnd() * 6, vr: (rnd() - 0.5) * 0.2, c: rnd() < 0.5 ? 'a' : 'b',
    }));
    const city = (depth, minH, maxH) => {
      const out = [];
      let x = -200;
      const end = L.pxW * depth + 3000;
      while (x < end) {
        const w = 40 + rnd() * 90, h = minH + rnd() * (maxH - minH);
        const wins = [];
        for (let wy = 14; wy < h - 10; wy += 16) for (let wx = 8; wx < w - 8; wx += 14) if (rnd() < 0.18) wins.push([wx, wy]);
        out.push({ x, w, h, wins, antenna: rnd() < 0.2 });
        x += w + rnd() * 18;
      }
      return out;
    };
    return { stars, shapes, far: city(0.25, 80, 220), near: city(0.45, 60, 170) };
  }

  function polygon(x, y, r, sides, rot) {
    ctx.beginPath();
    if (sides === 0) { ctx.arc(x, y, r, 0, Math.PI * 2); return; }
    for (let i = 0; i <= sides; i++) {
      const a = rot + (i / sides) * Math.PI * 2;
      const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
  }

  function drawBackground() {
    const th = level.theme;
    const bg = level.bg;

    const sky = ctx.createLinearGradient(0, 0, 0, viewH);
    sky.addColorStop(0, th.sky[0]);
    sky.addColorStop(1, th.sky[1]);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, viewW, viewH);

    // étoiles
    for (const s of bg.stars) {
      const x = (((s.x - cam.x * 0.04) % 1600) + 1600) % 1600;
      const y = (((s.y - cam.y * 0.04) % 900) + 900) % 900;
      const a = 0.35 + 0.35 * Math.sin(worldTime * 2 + s.tw);
      ctx.fillStyle = `rgba(255,255,255,${a})`;
      for (let ox = x; ox < viewW; ox += 1600) for (let oy = y; oy < viewH; oy += 900) ctx.fillRect(ox, oy, s.s, s.s);
    }

    // soleil rétro
    const groundScreen = viewH + (level.pxH - viewH - cam.y) * 0.12;
    const sunX = viewW * 0.68 - cam.x * 0.02;
    const sunY = groundScreen - viewH * 0.28;
    const sunR = Math.min(170, viewH * 0.3);
    const sg = ctx.createLinearGradient(0, sunY - sunR, 0, sunY + sunR);
    sg.addColorStop(0, rgba(th.a, 0.85));
    sg.addColorStop(1, rgba(th.b, 0.55));
    ctx.save();
    ctx.shadowColor = th.b;
    ctx.shadowBlur = 60;
    ctx.fillStyle = sg;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = th.sky[1];
    for (let i = 0; i < 7; i++) {
      const yy = sunY + sunR * (0.1 + i * 0.14);
      ctx.fillRect(sunX - sunR, yy, sunR * 2, 2 + i * 1.4);
    }

    // formes géométriques flottantes
    ctx.lineWidth = 2;
    for (const s of bg.shapes) {
      const x = (((s.x - cam.x * 0.12) % 2400) + 2400) % 2400 - 200;
      const y = s.y - cam.y * 0.1 + Math.sin(worldTime * 0.4 + s.rot) * 10;
      ctx.strokeStyle = rgba(th[s.c], 0.13);
      polygon(x, y, s.r, s.sides, s.rot + worldTime * s.vr);
      ctx.stroke();
    }

    // villes en parallaxe
    const drawCity = (list, p, color, edge, winAlpha) => {
      const base = viewH + (level.pxH - viewH - cam.y) * p;
      ctx.fillStyle = color;
      for (const b of list) {
        const x = b.x - cam.x * p;
        if (x > viewW || x + b.w < 0) continue;
        ctx.fillRect(x, base - b.h, b.w, b.h + 400);
        if (b.antenna) ctx.fillRect(x + b.w / 2 - 1, base - b.h - 24, 2, 24);
      }
      ctx.fillStyle = edge;
      for (const b of list) {
        const x = b.x - cam.x * p;
        if (x > viewW || x + b.w < 0) continue;
        ctx.fillRect(x, base - b.h, b.w, 2);
      }
      if (winAlpha) {
        ctx.fillStyle = rgba(th.a, winAlpha);
        for (const b of list) {
          const x = b.x - cam.x * p;
          if (x > viewW || x + b.w < 0) continue;
          for (const [wx, wy] of b.wins) ctx.fillRect(x + wx, base - b.h + wy, 6, 4);
        }
      }
    };
    drawCity(bg.far, 0.25, mix(th.sky[1], '#000000', 0.25), rgba(th.b, 0.35), 0.12);
    drawCity(bg.near, 0.45, mix(th.sky[0], '#000000', 0.3), rgba(th.a, 0.35), 0.25);
  }

  function drawTiles() {
    const th = level.theme;
    const c0 = Math.max(0, Math.floor(cam.x / T) - 1), c1 = Math.min(level.W - 1, Math.ceil((cam.x + viewW) / T) + 1);
    const r0 = Math.max(0, Math.floor(cam.y / T) - 1), r1 = Math.min(level.H - 1, Math.ceil((cam.y + viewH) / T) + 1);
    const g = level.grid;
    const solid = (c, r) => tileAt(c, r) === '#';

    // remplissage par segments (évite les joints visibles)
    const fill = ctx.createLinearGradient(0, cam.y, 0, cam.y + viewH);
    fill.addColorStop(0, mix(th.b, '#05060f', 0.8));
    fill.addColorStop(1, mix(th.b, '#05060f', 0.9));
    ctx.fillStyle = fill;
    for (let r = r0; r <= r1; r++) {
      let start = -1;
      for (let c = c0; c <= c1 + 1; c++) {
        const s = c <= c1 && g[r][c] === '#';
        if (s && start < 0) start = c;
        if (!s && start >= 0) { ctx.fillRect(start * T, r * T, (c - start) * T, T + 0.5); start = -1; }
      }
    }

    // motif intérieur
    ctx.strokeStyle = rgba(th.a, 0.05);
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (g[r][c] !== '#') continue;
      ctx.rect(c * T + 6, r * T + 6, T - 12, T - 12);
    }
    ctx.stroke();

    // halo sous les surfaces
    ctx.fillStyle = rgba(th.a, 0.07);
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (g[r][c] === '#' && !solid(c, r - 1)) ctx.fillRect(c * T, r * T, T, 10);
    }

    // contours néon des bords exposés
    ctx.beginPath();
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (g[r][c] !== '#') continue;
      const x = c * T, y = r * T;
      if (!solid(c, r - 1)) { ctx.moveTo(x, y); ctx.lineTo(x + T, y); }
      if (!solid(c, r + 1) && r + 1 < level.H) { ctx.moveTo(x, y + T); ctx.lineTo(x + T, y + T); }
      if (!solid(c - 1, r)) { ctx.moveTo(x, y); ctx.lineTo(x, y + T); }
      if (!solid(c + 1, r)) { ctx.moveTo(x + T, y); ctx.lineTo(x + T, y + T); }
    }
    ctx.lineCap = 'round';
    ctx.strokeStyle = rgba(th.a, 0.16);
    ctx.lineWidth = 8;
    ctx.stroke();
    ctx.strokeStyle = rgba(th.a, 0.9);
    ctx.lineWidth = 2;
    ctx.stroke();

    // plateformes fines
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (g[r][c] !== '=') continue;
      const x = c * T, y = r * T;
      ctx.fillStyle = rgba(th.b, 0.35);
      ctx.fillRect(x, y, T, 8);
      ctx.fillStyle = th.a;
      ctx.fillRect(x, y, T, 2);
      ctx.fillStyle = rgba(th.a, 0.25);
      ctx.fillRect(x + 4, y + 8, 2, 4);
      ctx.fillRect(x + T - 6, y + 8, 2, 4);
    }

    // pics
    ctx.save();
    ctx.shadowColor = '#ff3e6c';
    ctx.shadowBlur = 10;
    ctx.fillStyle = '#ff4d6d';
    ctx.beginPath();
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      const t = g[r][c];
      const x = c * T, y = r * T;
      if (t === '^') {
        for (let k = 0; k < 2; k++) {
          const bx = x + 2 + k * 14;
          ctx.moveTo(bx, y + T); ctx.lineTo(bx + 7, y + 12); ctx.lineTo(bx + 14, y + T);
        }
      } else if (t === 'v') {
        for (let k = 0; k < 2; k++) {
          const bx = x + 2 + k * 14;
          ctx.moveTo(bx, y); ctx.lineTo(bx + 7, y + T - 12); ctx.lineTo(bx + 14, y);
        }
      }
    }
    ctx.fill();
    ctx.restore();
  }

  function drawSigns() {
    ctx.font = '600 13px "Space Grotesk", system-ui, sans-serif';
    ctx.textBaseline = 'middle';
    for (const s of level.signs) {
      const x = s.x * T, y = s.y * T;
      if (x > cam.x + viewW + 300 || x < cam.x - 400) continue;
      const w = ctx.measureText(s.text).width + 20;
      ctx.fillStyle = 'rgba(10,12,30,0.55)';
      ctx.strokeStyle = 'rgba(255,255,255,0.12)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(x, y - 13, w, 26, 13);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillText(s.text, x + 10, y + 1);
    }
  }

  function drawMovers() {
    const th = level.theme;
    for (const m of level.movers) {
      ctx.save();
      ctx.shadowColor = th.a;
      ctx.shadowBlur = 14;
      const grd = ctx.createLinearGradient(m.x, m.y, m.x, m.y + m.h);
      grd.addColorStop(0, th.a);
      grd.addColorStop(1, th.b);
      ctx.fillStyle = grd;
      ctx.beginPath();
      ctx.roundRect(m.x, m.y, m.w, m.h, 6);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(5,6,15,0.55)';
      for (let i = 0; i < 3; i++) {
        const a = (Math.sin(worldTime * 6 - i) + 1) / 2;
        ctx.globalAlpha = 0.3 + a * 0.7;
        ctx.beginPath();
        ctx.arc(m.x + m.w / 2 + (i - 1) * 12, m.y + m.h / 2, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  function drawPads() {
    const th = level.theme;
    for (const p of level.pads) {
      const sq = p.squash;
      const x = p.x, y = p.y + T;
      ctx.fillStyle = 'rgba(255,255,255,0.15)';
      ctx.fillRect(x + 4, y - 6, T - 8, 6);
      // ressort
      const top = y - 14 + sq * 6 - Math.sin(worldTime * 4) * 1.5 * (1 - sq);
      ctx.strokeStyle = th.b;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 4; i++) {
        const yy = lerp(y - 6, top + 4, i / 4);
        ctx.lineTo(x + T / 2 + (i % 2 ? 6 : -6), yy);
      }
      ctx.stroke();
      ctx.save();
      ctx.shadowColor = th.b;
      ctx.shadowBlur = 16 + sq * 20;
      ctx.fillStyle = th.b;
      ctx.beginPath();
      ctx.roundRect(x + 2, top - 2, T - 4, 6, 3);
      ctx.fill();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      ctx.fillRect(x + 6, top - 2, T - 12, 1.5);
    }
  }

  function drawCheckpoints() {
    const th = level.theme;
    for (const cp of level.checkpoints) {
      const x = cp.x + T / 2 - 1, base = cp.y + T;
      const on = cp.active;
      ctx.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.35)';
      ctx.fillRect(x, base - 40, 2, 40);
      ctx.save();
      const col = on ? '#4ade80' : 'rgba(255,255,255,0.25)';
      if (on) { ctx.shadowColor = '#4ade80'; ctx.shadowBlur = 16; }
      ctx.fillStyle = col;
      ctx.beginPath();
      const wv = on ? Math.sin(worldTime * 6) * 3 : 0;
      ctx.moveTo(x + 2, base - 40);
      ctx.quadraticCurveTo(x + 12, base - 38 + wv, x + 22, base - 33 + wv);
      ctx.quadraticCurveTo(x + 12, base - 28 - wv, x + 2, base - 26);
      ctx.fill();
      ctx.restore();
      if (cp.wave > 0) {
        ctx.strokeStyle = rgba('#4ade80', cp.wave);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(x, base - 20, (1 - cp.wave) * 80, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = on ? rgba(th.a, 0.6) : 'rgba(255,255,255,0.2)';
      ctx.fillRect(x - 6, base - 3, 14, 3);
    }
  }

  function drawGems() {
    for (const g of level.gems) {
      if (g.taken) continue;
      const bob = Math.sin(worldTime * 3 + g.phase) * 3;
      const w = 9 * Math.abs(Math.cos(worldTime * 2 + g.phase)) + 2;
      ctx.save();
      ctx.translate(g.x, g.y + bob);
      ctx.shadowColor = '#ffd166';
      ctx.shadowBlur = 16;
      ctx.fillStyle = '#ffd166';
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(w, 0); ctx.lineTo(0, 11); ctx.lineTo(-w, 0);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.85)';
      ctx.beginPath();
      ctx.moveTo(0, -11); ctx.lineTo(w * 0.5, -2); ctx.lineTo(0, 0); ctx.lineTo(-w * 0.5, -2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  function drawGoal() {
    const g = level.goal;
    if (!g) return;
    const th = level.theme;
    ctx.save();
    ctx.translate(g.x, g.y);
    // halo
    const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 70);
    halo.addColorStop(0, rgba(th.a, 0.45));
    halo.addColorStop(1, rgba(th.a, 0));
    ctx.fillStyle = halo;
    ctx.fillRect(-70, -70, 140, 140);
    // anneaux tournants
    ctx.shadowColor = th.a;
    ctx.shadowBlur = 18;
    ctx.lineWidth = 3;
    for (let i = 0; i < 3; i++) {
      ctx.strokeStyle = i % 2 ? th.b : th.a;
      ctx.beginPath();
      ctx.ellipse(0, 0, 22 - i * 5, 30 - i * 6, worldTime * (1.5 + i) * (i % 2 ? -1 : 1), 0.3, Math.PI * 1.7);
      ctx.stroke();
    }
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, 0, 5 + Math.sin(worldTime * 5) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    // étincelles aspirées
    if (Math.random() < 0.3) {
      const a = Math.random() * Math.PI * 2;
      particles.push({ x: g.x + Math.cos(a) * 50, y: g.y + Math.sin(a) * 50, vx: -Math.cos(a) * 90, vy: -Math.sin(a) * 90, life: 0.5, max: 0.5, size: 2.5, color: th.a, grav: 0, rot: 0, vr: 0, shape: 'sq' });
    }
  }

  function drawPlayer() {
    const p = player;
    if (p.dead) return;
    const th = level.theme;

    // traînée
    for (let i = 0; i < p.trail.length - 1; i++) {
      const t = p.trail[i];
      const a = (i / p.trail.length) * 0.25 * t.a;
      ctx.fillStyle = rgba(th.a, a);
      ctx.beginPath();
      ctx.roundRect(t.x, t.y, p.w, p.h, 6);
      ctx.fill();
    }

    const cx = p.x + p.w / 2, by = p.y + p.h;
    const warpScale = 1 - p.warp;
    const size = 26;
    ctx.save();
    ctx.translate(cx, by - size / 2 + 2);
    if (p.spin > 0) ctx.rotate((1 - p.spin) * Math.PI * 2 * p.spinDir);
    if (p.warp > 0) ctx.rotate(p.warp * 8);
    ctx.scale(p.sx * warpScale, p.sy * warpScale);
    if (p.sliding) ctx.rotate(p.wallDir * -0.12);

    ctx.shadowColor = th.a;
    ctx.shadowBlur = 22 + (p.spawnFx > 0 ? 30 : 0);
    const body = ctx.createLinearGradient(-size / 2, -size / 2, size / 2, size / 2);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(0.45, th.a);
    body.addColorStop(1, th.b);
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.roundRect(-size / 2, -size / 2, size, size, 8);
    ctx.fill();
    ctx.shadowBlur = 0;

    // reflet
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.beginPath();
    ctx.roundRect(-size / 2 + 4, -size / 2 + 3, size * 0.45, 3, 2);
    ctx.fill();

    // yeux (regardent dans la direction du mouvement)
    const lookX = p.facing * 3.5;
    const lookY = clamp(p.vy / 300, -2, 2.5);
    const eh = p.blink > 0 ? 1.5 : 8;
    ctx.fillStyle = '#070816';
    ctx.beginPath();
    ctx.roundRect(-5 + lookX - 1.5, -4 + lookY - eh / 2 + 1, 3.5, eh, 2);
    ctx.roundRect(3 + lookX - 1.5, -4 + lookY - eh / 2 + 1, 3.5, eh, 2);
    ctx.fill();
    ctx.restore();
  }

  function drawParticles() {
    for (const q of particles) {
      const a = clamp(q.life / q.max, 0, 1);
      ctx.globalAlpha = a;
      if (q.shape === 'ring') {
        ctx.strokeStyle = q.color;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(q.x, q.y, q.size * (2 - a), 0, Math.PI * 2);
        ctx.stroke();
      } else if (q.shape === 'diamond') {
        ctx.fillStyle = q.color;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(Math.PI / 4 + q.rot);
        ctx.fillRect(-q.size / 2, -q.size / 2, q.size, q.size);
        ctx.restore();
      } else {
        ctx.fillStyle = q.color;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(q.rot);
        ctx.fillRect(-q.size / 2, -q.size / 2, q.size, q.size);
        ctx.restore();
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawVignette() {
    const g = ctx.createRadialGradient(viewW / 2, viewH / 2, viewH * 0.35, viewW / 2, viewH / 2, Math.max(viewW, viewH) * 0.75);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, viewW, viewH);
  }

  function render() {
    const k = dpr * scale;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    drawBackground();

    const sx = shake > 0 ? rand(-shake, shake) * 0.5 : 0;
    const sy = shake > 0 ? rand(-shake, shake) * 0.5 : 0;
    const ox = Math.round((-cam.x + sx) * k) / k;
    const oy = Math.round((-cam.y + sy) * k) / k;
    ctx.save();
    ctx.translate(ox, oy);
    drawSigns();
    drawTiles();
    drawMovers();
    drawPads();
    drawCheckpoints();
    drawGoal();
    drawGems();
    if (player && (state === 'play' || state === 'paused' || state === 'complete')) drawPlayer();
    drawParticles();
    ctx.restore();

    drawVignette();
  }

  // ------------------------------------------------------------------
  // Interface (écrans, HUD)
  // ------------------------------------------------------------------
  const screens = ['title', 'levels', 'controls', 'pause', 'complete', 'end'];
  function showScreen(name) {
    screens.forEach((s) => $('#screen-' + s).classList.toggle('active', s === name));
    const inGame = name === null || name === 'pause' || name === 'complete';
    $('#hud').classList.toggle('hidden', !inGame);
    touchEl.classList.toggle('hidden', !(isTouch && name === null));
    const first = name && $('#screen-' + name + ' .btn.primary, #screen-' + name + ' .level-card:not(.locked)');
    if (first && !isTouch) setTimeout(() => first.focus({ preventScroll: true }), 50);
    else if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function fadeTo(fn) {
    const f = $('#fade');
    f.classList.add('on');
    setTimeout(() => { fn(); f.classList.remove('on'); }, 300);
  }

  function updateHud(full) {
    if (!level) return;
    if (full) {
      $('#hud-level').textContent = level.index + 1;
      $('#hud-name').textContent = level.def.name;
      document.documentElement.style.setProperty('--a', level.theme.a);
      document.documentElement.style.setProperty('--b', level.theme.b);
    }
    $('#hud-gems').textContent = `${stats.gems}/${level.gems.length}`;
    $('#hud-deaths').textContent = stats.deaths;
    $('#hud-time').textContent = fmtTime(stats.time);
  }

  function showBanner() {
    const b = $('#banner');
    $('#banner-kicker').textContent = `NIVEAU ${level.index + 1}`;
    $('#banner-title').textContent = level.def.name;
    $('#banner-sub').textContent = level.def.subtitle || '';
    b.classList.remove('show');
    void b.offsetWidth;
    b.classList.add('show');
  }

  function resetInput() {
    input.left = input.right = input.jump = input.down = false;
    jumpQueued = jumpReleased = false;
    touchEl.querySelectorAll('.pressed').forEach((b) => b.classList.remove('pressed'));
  }

  function playLevel(i) {
    fadeTo(() => {
      resetInput();
      startLevel(i);
      state = 'play';
      showScreen(null);
    });
  }

  function startGame() {
    Sound.unlock();
    // reprend au premier niveau non terminé
    let i = 0;
    while (i < LEVELS.length - 1 && save.best[i] && i + 1 < save.unlocked) i++;
    playLevel(i);
  }

  function pause() {
    if (state !== 'play') return;
    state = 'paused';
    resetInput();
    showScreen('pause');
  }
  function resume() {
    state = 'play';
    resetInput();
    last = performance.now();
    showScreen(null);
  }
  function restartLevel() {
    if (!level) return;
    playLevel(level.index);
  }
  function nextLevel() {
    if (!level) return;
    if (level.index + 1 < LEVELS.length) playLevel(level.index + 1);
    else fadeTo(showEnd);
  }

  function goTitle() {
    state = 'title';
    if (!level || state === 'title') { level = loadLevel(0); player = null; }
    showScreen('title');
  }

  function showLevels() {
    state = 'levels';
    buildLevelGrid();
    showScreen('levels');
  }

  const STAR_SVG = '<svg viewBox="0 0 24 24"><path d="m12 2 3 6.6 7 .8-5.2 4.8 1.4 7L12 17.7 5.8 21.2l1.4-7L2 9.4l7-.8Z"/></svg>';

  function totalStars() {
    return Object.values(save.best).reduce((s, b) => s + (b.stars || 0), 0);
  }

  function buildLevelGrid() {
    const grid = $('#level-grid');
    grid.innerHTML = '';
    LEVELS.forEach((L, i) => {
      const locked = i >= save.unlocked;
      const best = save.best[i];
      const card = document.createElement('button');
      card.className = 'level-card' + (locked ? ' locked' : '');
      card.style.setProperty('--ca', L.theme.a);
      const stars = [0, 1, 2].map((k) => STAR_SVG.replace('<svg', `<svg class="${best && best.stars > k ? 'on' : ''}"`)).join('');
      card.innerHTML = `
        <div class="mini-stars">${stars}</div>
        <div class="num">${String(i + 1).padStart(2, '0')}</div>
        <div class="name">${L.name}</div>
        <div class="best">${best ? 'Record ' + fmtTime(best.time) : locked ? 'Verrouillé' : 'Pas encore joué'}</div>
        ${locked ? '<div class="lock"><svg viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg></div>' : ''}`;
      if (!locked) card.addEventListener('click', () => { Sound.play('click'); playLevel(i); });
      grid.appendChild(card);
    });
    $('#total-stars').innerHTML = `${STAR_SVG} ${totalStars()} / ${LEVELS.length * 3}`;
  }

  function completeLevel() {
    if (state !== 'play') return;
    state = 'complete';
    completeTimer = 0.9;
    Sound.play('win');
    shake = 6;
    const g = level.goal;
    burst(g.x, g.y, 50, { colors: [level.theme.a, level.theme.b, '#ffffff', '#ffd166'], speed: 380, life: 1, grav: 300 });

    const i = level.index;
    const allGems = stats.gems === level.gems.length;
    const fast = stats.time <= level.def.par;
    const stars = 1 + (allGems ? 1 : 0) + (fast ? 1 : 0);
    const prev = save.best[i];
    const isRecord = !prev || stats.time < prev.time;
    save.best[i] = {
      time: prev ? Math.min(prev.time, stats.time) : stats.time,
      stars: Math.max(prev ? prev.stars : 0, stars),
      gems: Math.max(prev ? prev.gems : 0, stats.gems),
    };
    save.unlocked = Math.max(save.unlocked, Math.min(LEVELS.length, i + 2));
    persist();
    level.result = { stars, allGems, fast, isRecord: isRecord && !!prev };
  }

  function showComplete() {
    const r = level.result;
    $('#complete-name').textContent = level.def.name;
    $('#complete-time').textContent = fmtTime(stats.time);
    $('#complete-gems').textContent = `${stats.gems}/${level.gems.length}`;
    $('#complete-deaths').textContent = stats.deaths;
    const starEls = document.querySelectorAll('#complete-stars .star');
    starEls.forEach((s) => { s.classList.remove('on'); s.style.animationDelay = ''; });
    showScreen('complete');
    starEls.forEach((s, k) => {
      if (k < r.stars) {
        s.style.animationDelay = `${0.25 + k * 0.22}s`;
        void s.offsetWidth;
        s.classList.add('on');
      }
    });
    $('#star-rules').innerHTML = `
      <li class="ok">Atteindre le portail</li>
      <li class="${r.allGems ? 'ok' : ''}">Ramasser tous les cristaux</li>
      <li class="${r.fast ? 'ok' : ''}">Finir en moins de ${level.def.par} s</li>`;
    $('#complete-record').classList.toggle('hidden', !r.isRecord);
    $('#btn-next span').textContent = level.index + 1 < LEVELS.length ? 'Niveau suivant' : 'Terminer';
  }

  function showEnd() {
    state = 'end';
    $('#end-score').innerHTML = `${STAR_SVG} ${totalStars()} / ${LEVELS.length * 3}`;
    showScreen('end');
  }

  function toggleSfx() {
    const on = Sound.toggleSfx();
    $('#btn-sfx').classList.toggle('off', !on);
  }
  function toggleMusic() {
    Sound.unlock();
    const on = Sound.toggleMusic();
    $('#btn-music').classList.toggle('off', !on);
  }

  // Boutons des menus
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    Sound.unlock();
    Sound.play('click');
    switch (btn.dataset.action) {
      case 'play': startGame(); break;
      case 'levels': showLevels(); break;
      case 'controls': state = 'controls'; showScreen('controls'); break;
      case 'back': goTitle(); break;
      case 'resume': resume(); break;
      case 'restart': restartLevel(); break;
      case 'next': nextLevel(); break;
      case 'title': fadeTo(goTitle); break;
    }
  });
  $('#btn-pause').addEventListener('click', () => (state === 'play' ? pause() : resume()));
  $('#btn-sfx').addEventListener('click', toggleSfx);
  $('#btn-music').addEventListener('click', toggleMusic);
  $('#btn-sfx').classList.toggle('off', !Sound.sfxOn);
  $('#btn-music').classList.toggle('off', !Sound.musicOn);
  document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') pause(); });

  // Démarrage : le niveau 1 sert de décor animé derrière le menu
  level = loadLevel(0);
  showScreen('title');
  requestAnimationFrame(frame);

  // Accès console pour le débogage : window.prism
  window.prism = {
    get state() { return state; }, get player() { return player; }, get level() { return level; },
    get stats() { return stats; }, input, playLevel, startLevel,
    // Simulation déterministe (tests automatisés) : ctrl(p, i) renvoie les touches voulues.
    simulate(frames, ctrl) {
      state = 'play';
      for (let i = 0; i < frames; i++) {
        const want = ctrl(player, i) || {};
        for (const k of ['left', 'right', 'jump', 'down']) {
          if (want[k] && !input[k]) press(k);
          if (!want[k] && input[k]) release(k);
        }
        step(1 / 120);
        if (state !== 'play') return { done: state, frame: i };
      }
      return { done: false };
    },
  };
})();
