/* =====================================================================
   RB / SPATIAL PORTFOLIO — HAND GESTURE LAYER (MediaPipe Hands)
   Maps real hand landmarks to:
     - pointer position  (index fingertip → screen coords)
     - click             (thumb + index pinch)
     - swipe nav         (quick horizontal / vertical hand motion)
     - zoom / expand     (fully spread fingers)
   Falls back gracefully to mouse if camera denied or MediaPipe fails.
   ===================================================================== */

import { bus } from './main.js';

const video = document.getElementById('gesture-video');
const canvas = document.getElementById('gesture-canvas');
const overlay = document.getElementById('gesture-overlay');
const ctx = canvas?.getContext('2d');

/* ---------- CONFIG ---------- */
const PINCH_RATIO_CLOSE = 0.36;
const PINCH_RATIO_OPEN  = 0.52;

// Swipe thresholds — tuned low so a casual flick registers reliably.
const SWIPE_WINDOW_MS   = 400;
const SWIPE_MIN_VEL     = 0.55;   // normalized units/sec — much more forgiving
const SWIPE_MIN_DELTA   = 0.10;   // minimum total motion along the swipe axis
const SWIPE_COOLDOWN_MS = 700;

// Dwell-scroll zones — hold your hand in the top/bottom band to scroll without a flick.
const DWELL_ZONE_TOP    = 0.22;   // above this (y < 0.22) = scroll up zone
const DWELL_ZONE_BOTTOM = 0.78;   // below this (y > 0.78) = scroll down zone
const DWELL_HOLD_MS     = 380;    // how long you must hold before it triggers
const DWELL_COOLDOWN_MS = 900;

// One-Euro filter.
const FILTER_MIN_CUTOFF = 1.4;
const FILTER_BETA       = 0.012;
const FILTER_D_CUTOFF   = 1.0;

/* ---------- STATE ---------- */
let mp;            // MediaPipe Hands instance
let camera;        // MediaPipe Camera wrapper
let targetPointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let renderedPointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let pinchedFrame = false;
let pinchedSticky = false;
let pinchedAt = 0;
let swipeBuffer = [];
let gestureRunning = false;
let lastLandmarks = null;

// Dwell-scroll state
let dwellZone = null;        // 'top' | 'bottom' | null
let dwellEnteredAt = 0;
let dwellLastFireAt = 0;

/* ---------- ONE-EURO FILTER ----------
   Smooths stable signals, passes fast movement through without lag.
   Implemented per-axis. See: https://gery.casiez.net/1euro/
------------------------------------------ */
class OneEuroFilter {
  constructor(minCutoff, beta, dCutoff) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = 0;
  }
  _alpha(cutoff, dt) {
    const tau = 1 / (2 * Math.PI * cutoff);
    return 1 / (1 + tau / dt);
  }
  filter(x, t) {
    if (this.xPrev === null) {
      this.xPrev = x;
      this.tPrev = t;
      return x;
    }
    const dt = Math.max(1e-3, (t - this.tPrev) / 1000);
    const dx = (x - this.xPrev) / dt;
    const aD = this._alpha(this.dCutoff, dt);
    const dxHat = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = this.minCutoff + this.beta * Math.abs(dxHat);
    const a = this._alpha(cutoff, dt);
    const xHat = a * x + (1 - a) * this.xPrev;
    this.xPrev = xHat;
    this.dxPrev = dxHat;
    this.tPrev = t;
    return xHat;
  }
  reset() { this.xPrev = null; this.dxPrev = 0; }
}

const filterX = new OneEuroFilter(FILTER_MIN_CUTOFF, FILTER_BETA, FILTER_D_CUTOFF);
const filterY = new OneEuroFilter(FILTER_MIN_CUTOFF, FILTER_BETA, FILTER_D_CUTOFF);

/* ---------- UTILITIES ---------- */
function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
function dist2D(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

// Fingers up? Rough heuristic using y-coordinates (camera is inverted).
function fingersSpread(landmarks) {
  // Use base-to-tip distance for each finger; if all 4 long fingers are extended, spread == true.
  const tips = [8, 12, 16, 20];
  const pips = [6, 10, 14, 18];
  let extended = 0;
  for (let i = 0; i < 4; i++) {
    const tip = landmarks[tips[i]];
    const pip = landmarks[pips[i]];
    // Fingertip should be above (smaller y) its PIP joint when extended
    if (tip.y < pip.y - 0.02) extended++;
  }
  // Thumb extension: compare thumb tip to MCP laterally
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const thumbOut = Math.abs(thumbTip.x - thumbIp.x) > 0.05;
  return extended >= 4 && thumbOut;
}

/* ---------- MEDIAPIPE INIT ---------- */
function initMediaPipe() {
  if (!window.Hands || !window.Camera) {
    console.warn('[gestures] MediaPipe libs not available — falling back to mouse.');
    bus.dispatchEvent(new CustomEvent('gesture:state', { detail: { active: false } }));
    return Promise.reject(new Error('MediaPipe missing'));
  }

  mp = new window.Hands({
    locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/hands@0.4.1675469240/${file}`,
  });

  mp.setOptions({
    maxNumHands: 1,
    modelComplexity: 0,        // fastest — plenty for single-hand tracking
    minDetectionConfidence: 0.7,
    minTrackingConfidence: 0.7, // higher = less flicker when the model is uncertain
  });

  mp.onResults(onResults);

  // 480x360 runs MediaPipe much faster than 640x480 with no practical accuracy loss
  // for a single hand at arm's length — the dominant cause of jitter is frame rate.
  camera = new window.Camera(video, {
    onFrame: async () => {
      await mp.send({ image: video });
    },
    width: 480,
    height: 360,
  });

  const maybe = camera.start();
  return Promise.resolve(maybe).then(() => {
    overlay.classList.remove('hidden');
    gestureRunning = true;
    resizeCanvas();
    bus.dispatchEvent(new CustomEvent('gesture:state', { detail: { active: true } }));
    console.info('[gestures] Hand tracking online.');
  });
}

function resizeCanvas() {
  if (!canvas) return;
  canvas.width = overlay.clientWidth;
  canvas.height = overlay.clientHeight;
}
window.addEventListener('resize', resizeCanvas);

/* ---------- RESULT HANDLER ----------
   MediaPipe runs at ~30fps. We use its landmarks to update the TARGET pointer,
   then interpolate to the rendered pointer in the rAF loop below at 60fps.
------------------------------------------ */
function onResults(results) {
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!results.multiHandLandmarks || results.multiHandLandmarks.length === 0) {
    lastLandmarks = null;
    filterX.reset();
    filterY.reset();
    resetDwell();
    bus.dispatchEvent(new CustomEvent('gesture:state', {
      detail: { active: true, pinched: false, spread: false },
    }));
    return;
  }

  const landmarks = results.multiHandLandmarks[0];
  lastLandmarks = landmarks;
  drawLandmarks(landmarks);

  const now = performance.now();

  // Hand size reference: distance from wrist (0) to middle-finger MCP (9).
  // This makes pinch threshold distance-invariant (hand near or far from camera).
  const handSize = Math.max(dist2D(landmarks[0], landmarks[9]), 0.08);

  // ---- Pointer: index fingertip (landmark 8), filtered ----
  const index = landmarks[8];
  const mirroredX = 1 - index.x;

  // Expand the usable pointer region slightly so edges of screen are reachable
  // without having to move the hand to the literal edge of the camera frame.
  const EDGE_PAD = 0.1;
  const nx = Math.max(0, Math.min(1, (mirroredX - EDGE_PAD) / (1 - 2 * EDGE_PAD)));
  const ny = Math.max(0, Math.min(1, (index.y - EDGE_PAD) / (1 - 2 * EDGE_PAD)));

  const rawX = nx * window.innerWidth;
  const rawY = ny * window.innerHeight;

  // One-Euro filter (silky smooth when still, snappy on fast moves)
  targetPointer.x = filterX.filter(rawX, now);
  targetPointer.y = filterY.filter(rawY, now);

  // ---- Pinch detection — relative to hand size, with hysteresis ----
  const thumb = landmarks[4];
  const pinchDist = dist2D(thumb, index);
  const pinchRatio = pinchDist / handSize;

  if (!pinchedFrame && pinchRatio < PINCH_RATIO_CLOSE) {
    pinchedFrame = true;
    pinchedSticky = true;
    pinchedAt = now;
    // Click at the CURRENT rendered cursor — not the raw landmark —
    // so the user clicks what they see under the ring.
    triggerClick(renderedPointer.x, renderedPointer.y);
  } else if (pinchedFrame && pinchRatio > PINCH_RATIO_OPEN) {
    pinchedFrame = false;
  }
  if (pinchedSticky && now - pinchedAt > 300) pinchedSticky = false;

  // ---- Swipe detection (wrist 0) — velocity-based ----
  const wrist = landmarks[0];
  swipeBuffer.push({ x: 1 - wrist.x, y: wrist.y, t: now });
  swipeBuffer = swipeBuffer.filter((p) => now - p.t < SWIPE_WINDOW_MS);
  detectSwipe();

  // ---- Dwell-scroll — hold hand in top/bottom zone for ~380ms ----
  detectDwell(wrist.y, now);

  // ---- Spread → "expand" ----
  const spread = fingersSpread(landmarks);

  bus.dispatchEvent(new CustomEvent('gesture:state', {
    detail: {
      active: true,
      pinched: pinchedFrame || pinchedSticky,
      spread,
    },
  }));
}

/* ---------- 60FPS POINTER LOOP ----------
   Runs independently of MediaPipe's frame rate so cursor movement is always
   buttery, even if the camera pipeline drops below 30fps.
------------------------------------------ */
function pointerLoop() {
  if (gestureRunning) {
    // Lerp the rendered pointer toward the filtered target. 0.35 feels responsive
    // without the jitter you get at 1.0 (direct set).
    const k = 0.35;
    renderedPointer.x += (targetPointer.x - renderedPointer.x) * k;
    renderedPointer.y += (targetPointer.y - renderedPointer.y) * k;

    bus.dispatchEvent(new CustomEvent('gesture:pointer', {
      detail: { x: renderedPointer.x, y: renderedPointer.y },
    }));
  }
  requestAnimationFrame(pointerLoop);
}
requestAnimationFrame(pointerLoop);

/* ---------- CANVAS VISUALIZATION ---------- */
const CONNECTIONS = [
  [0,1],[1,2],[2,3],[3,4],
  [0,5],[5,6],[6,7],[7,8],
  [5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],
  [13,17],[17,18],[18,19],[19,20],
  [0,17],
];

function drawLandmarks(landmarks) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.lineWidth = 1.4;
  ctx.strokeStyle = 'rgba(56, 240, 255, 0.85)';
  ctx.fillStyle = 'rgba(56, 240, 255, 1)';
  ctx.shadowColor = 'rgba(56, 240, 255, 0.9)';
  ctx.shadowBlur = 8;

  // lines
  CONNECTIONS.forEach(([a, b]) => {
    const pa = landmarks[a];
    const pb = landmarks[b];
    ctx.beginPath();
    ctx.moveTo(pa.x * w, pa.y * h);
    ctx.lineTo(pb.x * w, pb.y * h);
    ctx.stroke();
  });

  // joints
  landmarks.forEach((p, i) => {
    const tips = [4, 8, 12, 16, 20];
    const size = tips.includes(i) ? 3.5 : 2;
    ctx.beginPath();
    ctx.arc(p.x * w, p.y * h, size, 0, Math.PI * 2);
    ctx.fill();
  });
}

/* ---------- SWIPE LOGIC ---------- */
let swipeCooldown = 0;
function detectSwipe() {
  if (performance.now() < swipeCooldown) return;
  if (pinchedFrame) return;
  if (swipeBuffer.length < 4) return;

  const first = swipeBuffer[0];
  const last = swipeBuffer[swipeBuffer.length - 1];
  const dt = (last.t - first.t) / 1000;
  if (dt < 0.05) return;

  const dx = last.x - first.x;
  const dy = last.y - first.y;
  const vx = dx / dt;
  const vy = dy / dt;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);

  const dominantX = absDx > absDy * 1.15;
  const dominantY = absDy > absDx * 1.15;

  if (dominantX && Math.abs(vx) > SWIPE_MIN_VEL && absDx > SWIPE_MIN_DELTA) {
    emitSwipe(vx > 0 ? 'right' : 'left');
  } else if (dominantY && Math.abs(vy) > SWIPE_MIN_VEL && absDy > SWIPE_MIN_DELTA) {
    emitSwipe(vy > 0 ? 'down' : 'up');
  }
}

function emitSwipe(direction) {
  swipeCooldown = performance.now() + SWIPE_COOLDOWN_MS;
  swipeBuffer = [];
  bus.dispatchEvent(new CustomEvent('gesture:swipe', { detail: { direction } }));
  bus.dispatchEvent(new CustomEvent('gesture:fired', { detail: { action: `swipe ${direction}` } }));
  bus.dispatchEvent(new CustomEvent('audio:blip'));
}

/* ---------- DWELL-SCROLL ----------
   Lets the user scroll through sections just by holding their hand
   near the top or bottom of the camera frame. No flick required.
------------------------------------------ */
function detectDwell(wristY, now) {
  if (pinchedFrame) { resetDwell(); return; }
  if (now - dwellLastFireAt < DWELL_COOLDOWN_MS) return;

  let zone = null;
  if (wristY < DWELL_ZONE_TOP) zone = 'top';
  else if (wristY > DWELL_ZONE_BOTTOM) zone = 'bottom';

  if (zone !== dwellZone) {
    dwellZone = zone;
    dwellEnteredAt = zone ? now : 0;
    // Broadcast dwell state so UI can show a progress ring
    bus.dispatchEvent(new CustomEvent('gesture:dwell', {
      detail: { zone, progress: 0 },
    }));
    return;
  }

  if (!zone) return;

  const held = now - dwellEnteredAt;
  const progress = Math.min(1, held / DWELL_HOLD_MS);
  bus.dispatchEvent(new CustomEvent('gesture:dwell', {
    detail: { zone, progress },
  }));

  if (held >= DWELL_HOLD_MS) {
    dwellLastFireAt = now;
    dwellEnteredAt = now + DWELL_COOLDOWN_MS; // prevent re-fire until cooldown passes
    // 'top' = user holding hand up = go to previous section
    // 'bottom' = user holding hand down = go to next section
    const direction = zone === 'top' ? 'down' : 'up';
    bus.dispatchEvent(new CustomEvent('gesture:swipe', { detail: { direction } }));
    bus.dispatchEvent(new CustomEvent('gesture:fired', {
      detail: { action: zone === 'top' ? 'scroll ↑' : 'scroll ↓' },
    }));
    bus.dispatchEvent(new CustomEvent('audio:blip'));
  }
}

function resetDwell() {
  if (dwellZone !== null) {
    bus.dispatchEvent(new CustomEvent('gesture:dwell', {
      detail: { zone: null, progress: 0 },
    }));
  }
  dwellZone = null;
  dwellEnteredAt = 0;
}

/* ---------- CLICK SYNTHESIS ---------- */
// When the user pinches, synthesize a click at the current pointer location.
function triggerClick(x, y) {
  // Always give audio + HUD feedback so user knows the pinch registered,
  // even if there's no clickable element under the cursor.
  bus.dispatchEvent(new CustomEvent('audio:blip'));
  bus.dispatchEvent(new CustomEvent('gesture:fired', { detail: { action: 'pinch' } }));

  const el = document.elementFromPoint(x, y);
  if (!el) return;

  // Bubble up to find the nearest clickable
  const target = el.closest('a, button, [data-goto]');
  if (!target) return;

  // Flash feedback ring
  target.animate([
    { boxShadow: '0 0 0 0 rgba(56,240,255,0.6)' },
    { boxShadow: '0 0 0 24px rgba(56,240,255,0)' },
  ], { duration: 600, easing: 'ease-out' });

  target.click();
}

/* ---------- REQUEST FLOW ---------- */
bus.addEventListener('gesture:request', () => {
  if (gestureRunning) return;
  initMediaPipe().catch((err) => {
    console.warn('[gestures] init failed:', err);
    // Graceful fallback — keep the experience going with mouse only,
    // but surface a toast so the user knows what happened.
    bus.dispatchEvent(new CustomEvent('gesture:state', { detail: { active: false } }));
    const reason = (err && (err.name || err.message)) || 'unknown';
    let msg = 'Camera unavailable — using mouse. ';
    if (/Permission|Denied|NotAllowed/i.test(reason)) {
      msg += 'Click the camera icon in the address bar to allow access, then press G.';
    } else if (/NotFound/i.test(reason)) {
      msg += 'No camera detected on this device.';
    } else if (/MediaPipe/i.test(reason)) {
      msg += 'Gesture library failed to load — check your network.';
    } else {
      msg += 'Press G to retry.';
    }
    bus.dispatchEvent(new CustomEvent('toast', { detail: { message: msg, kind: 'warn' } }));
  });
});

// Allow the user to retry / toggle gesture mode with the G key
window.addEventListener('keydown', (e) => {
  if (e.key === 'g' || e.key === 'G') {
    if (gestureRunning) {
      // Soft stop: can't actually stop MediaPipe without reloading, but hide overlay
      overlay.classList.add('hidden');
      gestureRunning = false;
      bus.dispatchEvent(new CustomEvent('gesture:state', { detail: { active: false } }));
    } else {
      bus.dispatchEvent(new CustomEvent('gesture:request'));
    }
  }
});

/* ---------- BACKGROUND SWIPE SUPPORT for mouse too ---------- */
// Not used, but leaves hook open for future gamepad/keyboard shortcuts.
