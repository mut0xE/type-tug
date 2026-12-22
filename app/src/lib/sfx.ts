"use client";

/**
 * Game sound effects, synthesized at runtime with the Web Audio API.
 * No audio files: nothing to license, nothing to download.
 */

type Sfx =
  | "key"
  | "miss"
  | "laneWin"
  | "laneLost"
  | "newWord"
  | "tick"
  | "start"
  | "win"
  | "lose"
  | "draw"
  | "join"
  | "danger"
  | "matchPoint"
  | "shuffle"
;

const MUTE_KEY = "typetug:muted";
const MUSIC_KEY = "typetug:music-off";
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let musicBus: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
let lastKey = 0;
const listeners = new Set<(m: boolean) => void>();

/** Slider levels, 0 to 1. 0.7 is the designed mix; 1 is about twice as loud. */
export type Channel = "music" | "sfx";
const VOL_KEYS: Record<Channel, string> = { music: "typetug:vol-music", sfx: "typetug:vol-sfx" };
const DEFAULT_VOL = 0.7;

export function getVolume(ch: Channel): number {
  if (typeof window === "undefined") return DEFAULT_VOL;
  const v = Number(localStorage.getItem(VOL_KEYS[ch]));
  return localStorage.getItem(VOL_KEYS[ch]) === null || !Number.isFinite(v) ? DEFAULT_VOL : Math.min(1, Math.max(0, v));
}

export function setVolume(ch: Channel, v: number) {
  localStorage.setItem(VOL_KEYS[ch], String(Math.min(1, Math.max(0, v))));
  listeners.forEach((f) => f(isMuted()));
  if (ch === "sfx") syncSfxVolume();
  else syncMusicVolume();
}

/** Squared curve: the slider feels even to the ear instead of jumping at the bottom. */
const curve = (v: number) => (v / DEFAULT_VOL) ** 2;
const sfxTarget = () => (isMuted() ? 0 : 0.35 * curve(getVolume("sfx")));

function syncSfxVolume() {
  if (!ctx || !master) return;
  master.gain.setTargetAtTime(sfxTarget(), ctx.currentTime, 0.05);
}

export function isMuted(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(MUTE_KEY) === "1";
}

export function setMuted(m: boolean) {
  localStorage.setItem(MUTE_KEY, m ? "1" : "0");
  listeners.forEach((f) => f(m));
  syncMusicVolume();
  syncSfxVolume();
}

export function isMusicOff(): boolean {
  if (typeof window === "undefined") return true;
  return localStorage.getItem(MUSIC_KEY) === "1";
}

export function setMusicOff(off: boolean) {
  localStorage.setItem(MUSIC_KEY, off ? "1" : "0");
  listeners.forEach((f) => f(isMuted()));
  syncMusicVolume();
}

export function onMuteChange(f: (m: boolean) => void) {
  listeners.add(f);
  return () => void listeners.delete(f);
}

function audio(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = sfxTarget();
    // A gentle limiter so overlapping sounds never clip.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    master.connect(comp).connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = musicTarget();
    musicBus.connect(comp);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

/** Browsers only allow audio after a gesture: unlock on the first one. */
if (typeof window !== "undefined") {
  const unlock = () => {
    audio();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock);
  window.addEventListener("keydown", unlock);
}

function tone(
  c: AudioContext,
  freq: number,
  at: number,
  dur: number,
  { type = "sine" as OscillatorType, vol = 0.5, slideTo = 0, attack = 0.005, dest = master as AudioNode | null } = {},
) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, at);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(dest ?? master!);
  o.start(at);
  o.stop(at + dur + 0.02);
}

function noise(
  c: AudioContext,
  at: number,
  dur: number,
  { vol = 0.3, freq = 2000, q = 1, dest = master as AudioNode | null } = {},
) {
  const s = c.createBufferSource();
  s.buffer = noiseBuf;
  const f = c.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = freq;
  f.Q.value = q;
  const g = c.createGain();
  g.gain.setValueAtTime(vol, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(dest ?? master!);
  s.start(at);
  s.stop(at + dur + 0.02);
}

const N = (semis: number) => 440 * 2 ** (semis / 12); // semitones from A4

export function play(name: Sfx) {
  if (isMuted() || getVolume("sfx") === 0) return;
  const c = audio();
  if (!c || !master) return;
  const t = c.currentTime + 0.005;
  switch (name) {
    case "key": {
      // Fast typing: skip keys closer than 25 ms so clicks don't pile up.
      if (t - lastKey < 0.025) return;
      lastKey = t;
      noise(c, t, 0.035, { vol: 0.5, freq: 3500 + Math.random() * 1500, q: 2 });
      tone(c, 900 + Math.random() * 200, t, 0.045, { type: "triangle", vol: 0.25 });
      break;
    }
    case "miss":
      tone(c, 160, t, 0.14, { type: "square", vol: 0.18, slideTo: 90 });
      noise(c, t, 0.08, { vol: 0.15, freq: 400, q: 0.7 });
      break;
    case "newWord":
      tone(c, N(3), t, 0.08, { type: "triangle", vol: 0.25 });
      tone(c, N(10), t + 0.07, 0.12, { type: "triangle", vol: 0.25 });
      break;
    case "laneWin":
      [0, 4, 7, 12].forEach((s, i) => tone(c, N(s + 3), t + i * 0.06, 0.18, { type: "square", vol: 0.14 }));
      noise(c, t, 0.25, { vol: 0.12, freq: 6000, q: 0.5 });
      break;
    case "laneLost":
      [7, 3, 0].forEach((s, i) => tone(c, N(s - 2), t + i * 0.1, 0.2, { type: "sawtooth", vol: 0.1 }));
      break;
    case "tick":
      tone(c, 1500, t, 0.05, { type: "sine", vol: 0.25 });
      break;
    case "start":
      // Three-beat count-in, then a high go.
      [0, 0.25, 0.5].forEach((d) => tone(c, N(-2), t + d, 0.12, { type: "square", vol: 0.15 }));
      tone(c, N(10), t + 0.75, 0.35, { type: "square", vol: 0.18 });
      break;
    case "win": {
      const mel = [0, 4, 7, 12, 7, 12, 16];
      mel.forEach((s, i) => tone(c, N(s + 3), t + i * 0.1, i === mel.length - 1 ? 0.6 : 0.14, { type: "square", vol: 0.13 }));
      [0, 4, 7].forEach((s) => tone(c, N(s - 9), t + 0.6, 0.8, { type: "triangle", vol: 0.15, attack: 0.03 }));
      break;
    }
    case "lose":
      [7, 6, 5, 4].forEach((s, i) => tone(c, N(s - 5), t + i * 0.22, i === 3 ? 0.7 : 0.2, { type: "triangle", vol: 0.22 }));
      break;
    case "draw":
      tone(c, N(3), t, 0.2, { type: "triangle", vol: 0.22 });
      tone(c, N(3), t + 0.25, 0.4, { type: "triangle", vol: 0.22 });
      break;
    case "join":
      tone(c, N(-5), t, 0.1, { type: "sine", vol: 0.3, slideTo: N(7) });
      break;
    case "danger":
      // One step from losing: a heartbeat and a low alarm.
      // Pitched high enough (with a click on top) for laptop speakers to carry.
      [0, 0.18, 0.7, 0.88].forEach((d, i) => {
        tone(c, 130, t + d, 0.16, { type: "triangle", vol: i % 2 ? 0.3 : 0.4, slideTo: 75 });
        noise(c, t + d, 0.04, { vol: 0.25, freq: 450, q: 1.2 });
      });
      tone(c, N(-14), t, 1.1, { type: "sawtooth", vol: 0.05, attack: 0.2 });
      tone(c, N(-13), t, 1.1, { type: "sawtooth", vol: 0.05, attack: 0.2 });
      break;
    case "matchPoint":
      // One step from winning: a rising call.
      [0, 5, 10].forEach((s, i) => tone(c, N(s + 3), t + i * 0.09, 0.16, { type: "square", vol: 0.14 }));
      break;
    case "shuffle":
      // New words from the VRF: a quick rolling scatter of blips.
      for (let i = 0; i < 7; i++)
        tone(c, 1200 + Math.random() * 1400, t + i * 0.045, 0.03, { type: "sine", vol: 0.1 * (1 - i / 9) });
      break;
  }
}

/* ---------------- background music ---------------- */

/**
 * A small step sequencer. Two moods share one chord loop (Am F C G):
 * "lobby" is slow and soft, "match" is faster with drums and an arpeggio.
 * Notes are scheduled slightly ahead of time so timers never cause drift.
 */
export type MusicMode = "off" | "lobby" | "match";

const CHORDS = [
  [-12, -9, -5], // Am  (A C E)
  [-16, -12, -9], // F  (F A C)
  [-9, -5, -2], // C   (C E G)
  [-14, -10, -7], // G (G B D)
];
const ROOTS = [-24, -28, -21, -26];

let mode: MusicMode = "off";
let timer: ReturnType<typeof setInterval> | null = null;
let step = 0;
let nextAt = 0;
let duck = 1;

function musicTarget() {
  // The match loop is denser, so it sits lower to leave room for typing sounds.
  return isMuted() || isMusicOff() ? 0 : (mode === "match" ? 0.28 : 0.4) * duck * curve(getVolume("music"));
}

function syncMusicVolume() {
  if (!ctx || !musicBus) return;
  musicBus.gain.setTargetAtTime(musicTarget(), ctx.currentTime, 0.15);
}

/** Lower the music for a moment, e.g. under a result jingle. */
export function duckMusic(seconds: number) {
  duck = 0.25;
  syncMusicVolume();
  setTimeout(() => {
    duck = 1;
    syncMusicVolume();
  }, seconds * 1000);
}

function scheduleStep(c: AudioContext, s: number, at: number, sixteenth: number) {
  const bus = musicBus;
  const bar = Math.floor(s / 16) % 4;
  const beat = s % 16;
  const chord = CHORDS[bar];
  const root = ROOTS[bar];
  if (mode === "lobby") {
    // Kept in the mid and upper register so laptop and phone speakers play it.
    if (beat === 0) chord.forEach((n) => pad(c, N(n + 12), at, sixteenth * 16, 0.07, bus));
    // Plucked bass on beats 1 and 3, an octave above a "real" bass.
    if (beat === 0 || beat === 8 || beat === 14)
      tone(c, N(root + 12 + (beat === 8 ? 7 : 0)), at, sixteenth * 3, { type: "triangle", vol: 0.3, dest: bus });
    // A bright, relaxed melody on eighth notes, from the chord tones.
    if (beat % 2 === 0 && (beat % 4 === 0 || Math.random() < 0.45)) {
      const n = chord[Math.floor(Math.random() * 3)] + 24;
      tone(c, N(n), at, sixteenth * 2.5, { type: "triangle", vol: 0.16, attack: 0.01, dest: bus });
    }
    // Soft shaker on the off-beats keeps a pulse.
    if (beat % 4 === 2) noise(c, at, 0.05, { vol: 0.07, freq: 7000, q: 1, dest: bus });
    return;
  }
  // match
  if (beat % 4 === 0) {
    tone(c, 120, at, 0.12, { type: "sine", vol: 0.55, slideTo: 45, dest: bus }); // kick
  }
  if (beat === 4 || beat === 12) noise(c, at, 0.12, { vol: 0.18, freq: 1800, q: 0.6, dest: bus }); // snare
  if (beat % 2 === 1) noise(c, at, 0.03, { vol: 0.08, freq: 8000, q: 1.5, dest: bus }); // hat
  if (beat % 2 === 0) {
    const n = beat % 4 === 0 ? root : root + 12;
    tone(c, N(n), at, sixteenth * 1.6, { type: "triangle", vol: 0.24, dest: bus }); // bass
  }
  const arp = [0, 1, 2, 1];
  tone(c, N(chord[arp[beat % 4]] + 12 + (bar === 3 && beat >= 8 ? 12 : 0)), at, sixteenth * 0.8, {
    type: "square",
    vol: 0.035,
    dest: bus,
  });
}

let pendingOff: ReturnType<typeof setTimeout> | null = null;

/** A held chord note: slow swell, sustain, gentle release. */
function pad(c: AudioContext, freq: number, at: number, dur: number, vol: number, dest: AudioNode | null) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "triangle";
  o.frequency.value = freq;
  o.detune.value = Math.random() * 10 - 5;
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vol, at + 0.4);
  g.gain.setValueAtTime(vol, at + dur - 0.4);
  g.gain.linearRampToValueAtTime(0, at + dur);
  o.connect(g).connect(dest ?? master!);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export function setMusic(next: MusicMode) {
  // Stopping waits a moment: moving from one page to the next (play list to
  // room lobby) keeps the same loop going instead of restarting it.
  if (pendingOff) clearTimeout(pendingOff);
  pendingOff = null;
  if (next === "off" && mode !== "off") {
    pendingOff = setTimeout(() => {
      pendingOff = null;
      startMusic("off");
    }, 300);
    return;
  }
  startMusic(next);
}

function startMusic(next: MusicMode) {
  if (next === mode) return;
  mode = next;
  syncMusicVolume();
  if (timer) clearInterval(timer);
  timer = null;
  if (mode === "off") return;
  const c = audio();
  if (!c) return;
  step = 0;
  nextAt = c.currentTime + 0.1;
  timer = setInterval(() => {
    if (c.state !== "running") {
      nextAt = c.currentTime + 0.1; // wait for the first click or key press
      return;
    }
    const bpm = mode === "match" ? 132 : 84;
    const sixteenth = 60 / bpm / 4;
    while (nextAt < c.currentTime + 0.15) {
      scheduleStep(c, step, nextAt, sixteenth);
      nextAt += sixteenth;
      step = (step + 1) % 64;
    }
  }, 30);
}
