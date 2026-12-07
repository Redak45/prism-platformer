/*
 * PRISM — sons et musique 100 % synthétisés (Web Audio API, aucun fichier audio).
 */
window.PrismAudio = (() => {
  let ctx = null;
  let master, sfxBus, musicBus;
  let sfxOn = true;
  let musicOn = true;
  let musicTimer = null;
  let step = 0;
  let nextTime = 0;

  const saved = JSON.parse(localStorage.getItem('prism-audio') || '{}');
  if (saved.sfx === false) sfxOn = false;
  if (saved.music === false) musicOn = false;

  function persist() {
    localStorage.setItem('prism-audio', JSON.stringify({ sfx: sfxOn, music: musicOn }));
  }

  // Le navigateur exige une interaction utilisateur avant de jouer du son.
  function unlock() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.7;
    master.connect(ctx.destination);
    sfxBus = ctx.createGain();
    sfxBus.gain.value = sfxOn ? 0.5 : 0;
    sfxBus.connect(master);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    musicBus = ctx.createGain();
    musicBus.gain.value = musicOn ? 0.16 : 0;
    musicBus.connect(lp);
    lp.connect(master);
    startMusic();
  }

  function tone(freq, dur, { type = 'square', vol = 0.3, slide = null, delay = 0, bus = sfxBus } = {}) {
    if (!ctx) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(bus);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.2, freq = 1200) {
    if (!ctx) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(sfxBus);
    src.start();
  }

  const sfx = {
    jump: () => tone(380, 0.12, { slide: 720, vol: 0.18 }),
    doubleJump: () => tone(620, 0.16, { type: 'triangle', slide: 1300, vol: 0.25 }),
    wallJump: () => { tone(300, 0.1, { slide: 600, vol: 0.16 }); noise(0.06, 0.15, 3000); },
    land: () => noise(0.07, 0.12, 600),
    gem: () => { tone(1046, 0.09, { type: 'sine', vol: 0.3 }); tone(1568, 0.16, { type: 'sine', vol: 0.25, delay: 0.06 }); },
    bounce: () => tone(180, 0.28, { type: 'sine', slide: 1100, vol: 0.4 }),
    death: () => { tone(320, 0.4, { type: 'sawtooth', slide: 50, vol: 0.25 }); noise(0.3, 0.3, 500); },
    checkpoint: () => [523, 659, 784].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.25, delay: i * 0.07 })),
    win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.28, delay: i * 0.09 })),
    click: () => tone(880, 0.05, { type: 'sine', vol: 0.15 }),
  };

  // --- Petite musique générative : basse + arpège, 4 accords en boucle ---
  const BPM = 104;
  const chords = [
    [57, 60, 64, 69], // Am
    [53, 57, 60, 65], // F
    [48, 52, 55, 60], // C
    [55, 59, 62, 67], // G
  ];
  const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

  function scheduleStep(t) {
    const bar = Math.floor(step / 16) % chords.length;
    const s = step % 16;
    const chord = chords[bar];
    const tt = t - ctx.currentTime;
    if (s % 4 === 0) tone(midi(chord[0] - 12), 0.42, { type: 'triangle', vol: 0.5, delay: tt, bus: musicBus });
    const arp = [0, 2, 1, 3, 2, 1, 3, 2];
    if (s % 2 === 0) tone(midi(chord[arp[(s / 2) % 8]] + 12), 0.18, { type: 'sine', vol: 0.22, delay: tt, bus: musicBus });
    if (s === 14 && bar === 3) tone(midi(chord[3] + 12), 0.3, { type: 'square', vol: 0.06, delay: tt, bus: musicBus });
    step++;
  }

  function startMusic() {
    if (!ctx || musicTimer) return;
    nextTime = ctx.currentTime + 0.1;
    const stepDur = 60 / BPM / 4;
    musicTimer = setInterval(() => {
      while (nextTime < ctx.currentTime + 0.2) {
        scheduleStep(nextTime);
        nextTime += stepDur;
      }
    }, 50);
  }

  return {
    unlock,
    play(name) { if (sfxOn && sfx[name]) sfx[name](); },
    get sfxOn() { return sfxOn; },
    get musicOn() { return musicOn; },
    toggleSfx() {
      sfxOn = !sfxOn;
      if (sfxBus) sfxBus.gain.value = sfxOn ? 0.5 : 0;
      persist();
      return sfxOn;
    },
    toggleMusic() {
      musicOn = !musicOn;
      if (musicBus) musicBus.gain.setTargetAtTime(musicOn ? 0.16 : 0, ctx.currentTime, 0.1);
      persist();
      return musicOn;
    },
  };
})();
