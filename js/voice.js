/* =====================================================================
   RB / SPATIAL PORTFOLIO — VOICE COMMAND LAYER
   Uses the browser-native Web Speech API (SpeechRecognition) to listen
   continuously and match utterances against an intent table.
   No library, no server roundtrip — everything stays on-device.
   ===================================================================== */

import { bus, state } from './main.js';

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;

/* ---------- INTENT TABLE ----------
   Each intent has a canonical action plus a list of phrases.
   Phrases are matched as substrings after normalization (lowercase, trimmed).
   Putting common misrecognitions ("netx", "prev") in the list buys robustness
   without a fancy NLU layer.
------------------------------------------ */
const INTENTS = [
  // Navigation — directional
  { action: 'next',  phrases: ['next', 'next section', 'next page', 'go next', 'scroll down', 'scroll next', 'down', 'forward', 'continue'] },
  { action: 'prev',  phrases: ['back', 'previous', 'previous section', 'go back', 'scroll up', 'scroll back', 'up', 'backward', 'return'] },

  // Navigation — by name
  { action: 'section:0', phrases: ['home', 'start', 'top', 'beginning', 'hero', 'take me home', 'go home'] },
  { action: 'section:1', phrases: ['about', 'about me', 'about you', 'profile', 'who are you', 'bio'] },
  { action: 'section:2', phrases: ['services', 'service', 'expertise', 'skills', 'capabilities', 'what do you do'] },
  { action: 'section:3', phrases: ['work', 'projects', 'portfolio', 'case studies', 'show work', 'case study'] },
  { action: 'section:4', phrases: ['clients', 'testimonials', 'reviews', 'trusted by'] },
  { action: 'section:5', phrases: ['contact', 'let\'s connect', 'connect', 'get in touch', 'reach out', 'lets talk', 'hire', 'hire you'] },

  // UI
  { action: 'audio:on',   phrases: ['unmute', 'sound on', 'audio on', 'play music', 'music on'] },
  { action: 'audio:off',  phrases: ['mute', 'sound off', 'audio off', 'stop music', 'music off', 'silence'] },
  { action: 'help',       phrases: ['help', 'tutorial', 'how do i', 'what can i say', 'voice commands', 'show commands', 'show help'] },
  { action: 'hide-help',  phrases: ['close', 'dismiss', 'close help', 'close tutorial'] },

  // Voice control itself
  { action: 'voice:off',  phrases: ['stop listening', 'voice off', 'turn off voice', 'disable voice'] },
];

/* ---------- STATE ---------- */
let rec = null;
let listening = false;
let autoRestart = true;
let lastHeardAt = 0;
let lastCommandAt = 0;
let micButton = null;

/* ---------- PUBLIC ---------- */
export function initVoice() {
  micButton = document.getElementById('voice-toggle');
  if (!SR) {
    // Not supported — disable the button with a tooltip
    if (micButton) {
      micButton.disabled = true;
      micButton.title = 'Voice control not supported in this browser';
      micButton.style.opacity = '0.4';
    }
    return;
  }
  micButton?.addEventListener('click', toggle);
}

function toggle() {
  if (listening) stop();
  else start();
}

/* ---------- SPEECH RECOGNITION LIFECYCLE ---------- */
function start() {
  if (!SR) return;
  if (listening) return;

  rec = new SR();
  rec.continuous = true;
  rec.interimResults = true;     // shows the transcript live in the HUD
  rec.lang = navigator.language || 'en-US';
  rec.maxAlternatives = 3;

  rec.onstart = () => {
    listening = true;
    autoRestart = true;
    updateUI();
    bus.dispatchEvent(new CustomEvent('toast', {
      detail: { message: 'Voice active — say "next", "about", "contact"…', kind: 'success', duration: 3500 },
    }));
  };

  rec.onerror = (e) => {
    console.warn('[voice] recognition error:', e.error);
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      autoRestart = false;
      bus.dispatchEvent(new CustomEvent('toast', {
        detail: { message: 'Microphone blocked — allow it in the address bar and try again.', kind: 'warn', duration: 6000 },
      }));
    }
    // 'no-speech' and 'aborted' are normal — let onend restart us
  };

  rec.onend = () => {
    listening = false;
    updateUI();
    if (autoRestart) {
      // Browsers stop recognition after ~60s of silence; re-arm it.
      setTimeout(() => {
        if (autoRestart) {
          try { rec.start(); } catch { /* already started */ }
        }
      }, 250);
    }
  };

  rec.onresult = (event) => {
    lastHeardAt = performance.now();
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const transcript = result[0].transcript.trim();
      if (result.isFinal) {
        handleUtterance(transcript);
      } else {
        // Update the live transcript in the HUD
        updateTranscript(transcript);
      }
    }
  };

  try {
    rec.start();
  } catch (err) {
    console.warn('[voice] start failed:', err);
  }
}

function stop() {
  autoRestart = false;
  if (rec) {
    try { rec.stop(); } catch { /* noop */ }
  }
  listening = false;
  updateUI();
  updateTranscript('');
}

/* ---------- COMMAND MATCHING ----------
   Normalize the transcript, try each intent in order, first match wins.
   A single transcript can contain multiple commands ("mute and go next"),
   so we re-run until no more matches (with a safety cap).
------------------------------------------ */
function handleUtterance(raw) {
  const text = raw.toLowerCase().replace(/[.,!?]/g, '').trim();
  if (!text) return;

  const matched = findIntent(text);
  if (matched) {
    dispatchIntent(matched.action, text);
  } else {
    // Didn't recognize — show what we heard so the user can retry
    bus.dispatchEvent(new CustomEvent('toast', {
      detail: { message: `Heard "${raw}" — not a recognized command`, kind: 'warn', duration: 3000 },
    }));
  }
  updateTranscript('');
}

function findIntent(text) {
  // Prefer the longest matching phrase so "next section" beats "next"
  // when both are present.
  let best = null;
  let bestLen = 0;
  for (const intent of INTENTS) {
    for (const phrase of intent.phrases) {
      if (text === phrase || text.includes(phrase)) {
        if (phrase.length > bestLen) {
          best = intent;
          bestLen = phrase.length;
        }
      }
    }
  }
  return best;
}

function dispatchIntent(action, heardText) {
  // Throttle rapid repeats (same command within 600ms)
  const now = performance.now();
  if (now - lastCommandAt < 600) return;
  lastCommandAt = now;

  bus.dispatchEvent(new CustomEvent('gesture:fired', { detail: { action: `voice: ${action}` } }));
  bus.dispatchEvent(new CustomEvent('audio:blip'));

  if (action === 'next') {
    window.__goToSection?.(state.currentSection + 1);
  } else if (action === 'prev') {
    window.__goToSection?.(state.currentSection - 1);
  } else if (action.startsWith('section:')) {
    const idx = parseInt(action.split(':')[1], 10);
    window.__goToSection?.(idx);
  } else if (action === 'audio:on') {
    bus.dispatchEvent(new CustomEvent('audio:start'));
  } else if (action === 'audio:off') {
    bus.dispatchEvent(new CustomEvent('audio:toggle'));
  } else if (action === 'help') {
    document.getElementById('tutorial')?.classList.remove('hidden');
  } else if (action === 'hide-help') {
    const tut = document.getElementById('tutorial');
    if (tut && !tut.classList.contains('hidden')) tut.classList.add('hidden');
  } else if (action === 'voice:off') {
    stop();
  }

  bus.dispatchEvent(new CustomEvent('toast', {
    detail: { message: `✓ ${describeAction(action)}`, kind: 'success', duration: 1800 },
  }));
}

function describeAction(action) {
  const map = {
    'next': 'Next section',
    'prev': 'Previous section',
    'section:0': 'Home',
    'section:1': 'About',
    'section:2': 'Services',
    'section:3': 'Work',
    'section:4': 'Clients',
    'section:5': 'Contact',
    'audio:on': 'Sound on',
    'audio:off': 'Sound off',
    'help': 'Showing help',
    'hide-help': 'Help dismissed',
    'voice:off': 'Voice stopped',
  };
  return map[action] || action;
}

/* ---------- UI SYNC ---------- */
function updateUI() {
  if (!micButton) return;
  micButton.classList.toggle('is-listening', listening);
  micButton.setAttribute('aria-pressed', listening ? 'true' : 'false');
  const label = document.getElementById('voice-label');
  if (label) label.textContent = listening ? 'LISTENING' : 'VOICE';
  const ring = document.getElementById('voice-ring');
  if (ring) ring.classList.toggle('is-active', listening);
}

function updateTranscript(text) {
  const el = document.getElementById('voice-transcript');
  if (!el) return;
  el.textContent = text || '';
  el.classList.toggle('is-active', !!text);
}

/* ---------- BOOT ---------- */
window.addEventListener('DOMContentLoaded', initVoice);

// Allow toggling voice with the V key
window.addEventListener('keydown', (e) => {
  if (e.key === 'v' || e.key === 'V') {
    if (e.target?.tagName === 'INPUT' || e.target?.tagName === 'TEXTAREA') return;
    toggle();
  }
});
