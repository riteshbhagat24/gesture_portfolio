/* =====================================================================
   RB / SPATIAL PORTFOLIO — AMBIENT AUDIO LAYER
   Procedural ambient drone + pinch/nav interaction blips.
   Built with Web Audio API so there are no heavy audio assets to ship.
   ===================================================================== */

import { bus } from './main.js';

let ctx = null;
let master = null;
let ambient = null;
let playing = false;

/* ---------- SETUP ---------- */
function ensureContext() {
  if (ctx) return;
  const C = window.AudioContext || window.webkitAudioContext;
  if (!C) return;
  ctx = new C();
  master = ctx.createGain();
  master.gain.value = 0.3;
  master.connect(ctx.destination);

  // A soft lowpass to keep everything mellow
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 1800;
  lp.Q.value = 0.5;
  master.disconnect();
  master.connect(lp);
  lp.connect(ctx.destination);
}

/* ---------- AMBIENT DRONE ---------- */
function startAmbient() {
  if (!ctx || ambient) return;

  // Three detuned sine oscillators + subtle noise bed create a cinematic hum.
  const group = ctx.createGain();
  group.gain.value = 0.0;
  group.connect(master);
  ambient = group;

  const baseFreqs = [55, 82.4, 110]; // A1, E2, A2
  baseFreqs.forEach((f, i) => {
    const osc = ctx.createOscillator();
    osc.type = i === 0 ? 'sine' : (i === 1 ? 'triangle' : 'sine');
    osc.frequency.value = f;
    // Slow detune wobble for movement
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.08 + i * 0.03;
    lfoGain.gain.value = 2.5;
    lfo.connect(lfoGain).connect(osc.detune);
    lfo.start();

    const g = ctx.createGain();
    g.gain.value = 0.12 - i * 0.02;
    osc.connect(g).connect(group);
    osc.start();
  });

  // Soft noise bed
  const bufferSize = 2 * ctx.sampleRate;
  const noiseBuf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
  const data = noiseBuf.getChannelData(0);
  for (let i = 0; i < bufferSize; i++) {
    data[i] = (Math.random() * 2 - 1) * 0.15;
  }
  const noiseSource = ctx.createBufferSource();
  noiseSource.buffer = noiseBuf;
  noiseSource.loop = true;
  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.value = 600;
  noiseFilter.Q.value = 0.7;
  const noiseGain = ctx.createGain();
  noiseGain.gain.value = 0.04;
  noiseSource.connect(noiseFilter).connect(noiseGain).connect(group);
  noiseSource.start();

  // Fade in
  group.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 2.5);
  playing = true;
  broadcastState();
}

function stopAmbient() {
  if (!ctx || !ambient) return;
  const now = ctx.currentTime;
  ambient.gain.cancelScheduledValues(now);
  ambient.gain.linearRampToValueAtTime(0, now + 0.5);
  playing = false;
  broadcastState();
}

function broadcastState() {
  bus.dispatchEvent(new CustomEvent('audio:state', { detail: { playing } }));
}

/* ---------- UI BLIP (pinch / nav) ---------- */
function playBlip({ freq = 880, duration = 0.12, gain = 0.25 } = {}) {
  if (!ctx) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(freq * 0.5, now + duration);

  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, now);
  g.gain.exponentialRampToValueAtTime(gain, now + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(g).connect(master);
  osc.start(now);
  osc.stop(now + duration + 0.05);
}

/* ---------- EVENT BRIDGE ---------- */
bus.addEventListener('audio:start', () => {
  ensureContext();
  // Web Audio contexts can be in "suspended" state until a user gesture
  if (ctx && ctx.state === 'suspended') ctx.resume();
  startAmbient();
});

bus.addEventListener('audio:toggle', () => {
  if (!ctx) {
    ensureContext();
    if (ctx?.state === 'suspended') ctx.resume();
    startAmbient();
    return;
  }
  if (playing) stopAmbient();
  else {
    if (ctx.state === 'suspended') ctx.resume();
    // Recreate ambient if it was torn down
    if (!ambient) startAmbient();
    else {
      ambient.gain.linearRampToValueAtTime(1.0, ctx.currentTime + 0.8);
      playing = true;
      broadcastState();
    }
  }
});

bus.addEventListener('audio:blip', () => playBlip({ freq: 1600, duration: 0.1, gain: 0.18 }));

bus.addEventListener('section:change', () => {
  playBlip({ freq: 520, duration: 0.18, gain: 0.2 });
});
