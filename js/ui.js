/* =====================================================================
   RB / SPATIAL PORTFOLIO — UI ORCHESTRATION
   Boot screen, entry gate, nav, panel transitions, counters, cursor.
   ===================================================================== */

import { bus, state, goToSection } from './main.js';

/* ---------- DOM REFS ---------- */
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const boot = $('#boot');
const bootFill = $('#boot-fill');
const bootPct = $('#boot-pct');
const entry = $('#entry');
const enterGesture = $('#enter-gesture');
const enterMouse = $('#enter-mouse');
const hud = $('#hud');
const panels = $('#panels');
const navItems = $$('.hud__nav-item');
const sectionIndex = $('#section-index');
const progressFill = $('#progress-fill');
const hintText = $('#hint-text');
const clockEl = $('#clock');
const cursor = $('#cursor');
const gestureMode = $('#gesture-mode');
const gestureAction = $('#gesture-action');
const gestureStatusDot = $('#gesture-status');
const tutorial = $('#tutorial');
const tutorialClose = $('#tutorial-close');
const tutorialGotIt = $('#tutorial-got-it');
const toast = $('#toast');
const toastMsg = toast?.querySelector('.toast__msg');
const helpBadge = $('#help-badge');

/* ---------- BOOT SEQUENCE ---------- */
let bootProgress = 0;
const bootInterval = setInterval(() => {
  bootProgress += Math.random() * 9 + 3;
  if (bootProgress >= 100) {
    bootProgress = 100;
    clearInterval(bootInterval);
    finishBoot();
  }
  bootFill.style.width = `${bootProgress}%`;
  bootPct.textContent = `${String(Math.floor(bootProgress)).padStart(2, '0')}%`;
}, 140);

function finishBoot() {
  setTimeout(() => {
    boot.style.transition = 'opacity 0.7s cubic-bezier(0.16, 1, 0.3, 1)';
    boot.style.opacity = '0';
    setTimeout(() => {
      boot.classList.add('hidden');
      entry.classList.remove('hidden');
    }, 750);
  }, 400);
}

/* ---------- ENTRY GATE ---------- */
function revealExperience({ withGesture }) {
  entry.style.transition = 'opacity 0.8s cubic-bezier(0.16, 1, 0.3, 1), transform 0.8s cubic-bezier(0.16, 1, 0.3, 1)';
  entry.style.opacity = '0';
  entry.style.transform = 'scale(1.05)';

  setTimeout(() => {
    entry.classList.add('hidden');
    hud.classList.remove('hidden');
    panels.classList.remove('hidden');
    if (withGesture) {
      cursor.classList.remove('hidden');
      bus.dispatchEvent(new CustomEvent('gesture:request'));
      // Show the tutorial card after a brief delay so the scene has time to settle
      setTimeout(showTutorial, 1200);
      // Reveal the help badge so users can reopen the tutorial any time
      helpBadge?.classList.remove('hidden');
    }
    // Kick off audio (gated by user gesture)
    bus.dispatchEvent(new CustomEvent('audio:start'));
    // Animate HERO content in
    revealHero();
  }, 820);
}

enterGesture?.addEventListener('click', () => revealExperience({ withGesture: true }));
enterMouse?.addEventListener('click', () => revealExperience({ withGesture: false }));

/* ---------- HERO REVEAL (using GSAP for layered motion) ---------- */
function revealHero() {
  const gsap = window.gsap;
  const panel = document.querySelector('.panel--hero');
  if (!gsap || !panel) return;

  gsap.fromTo(
    panel.querySelector('.hero__kicker'),
    { y: 30, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.8, ease: 'expo.out', delay: 0.1 },
  );
  gsap.fromTo(
    panel.querySelectorAll('.hero__title-line'),
    { y: 80, opacity: 0 },
    { y: 0, opacity: 1, duration: 1.1, ease: 'expo.out', delay: 0.2, stagger: 0.12 },
  );
  gsap.fromTo(
    panel.querySelector('.hero__lead'),
    { y: 30, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.9, ease: 'expo.out', delay: 0.7 },
  );
  gsap.fromTo(
    panel.querySelectorAll('.hero__actions .btn'),
    { y: 24, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.8, ease: 'expo.out', delay: 0.9, stagger: 0.08 },
  );
  gsap.fromTo(
    panel.querySelectorAll('.stat'),
    { y: 24, opacity: 0 },
    { y: 0, opacity: 1, duration: 0.9, ease: 'expo.out', delay: 1.0, stagger: 0.08, onComplete: animateCounters },
  );
}

/* ---------- NUMBER COUNTERS ---------- */
function animateCounters() {
  $$('.stat__num').forEach((el) => {
    if (el.dataset.done) return;
    const target = parseInt(el.dataset.count, 10);
    const duration = 1800;
    const start = performance.now();
    const step = (t) => {
      const p = Math.min((t - start) / duration, 1);
      const eased = 1 - Math.pow(1 - p, 3);
      el.textContent = Math.floor(target * eased);
      if (p < 1) requestAnimationFrame(step);
      else { el.textContent = target; el.dataset.done = '1'; }
    };
    requestAnimationFrame(step);
  });
}

/* ---------- SECTION CHANGES ---------- */
function setActivePanel(index) {
  // Panels
  $$('.panel').forEach((p, i) => {
    p.classList.toggle('is-active', i === index);
  });
  // Nav
  navItems.forEach((n, i) => n.classList.toggle('is-active', i === index));
  // Rails
  if (sectionIndex) sectionIndex.textContent = String(index + 1).padStart(2, '0');
  if (progressFill) progressFill.style.width = `${((index + 1) / 6) * 100}%`;

  // Hint text per section
  const hints = [
    'move your index finger · pinch to interact · scroll or swipe to navigate',
    'this is the operator profile — glance through the highlights',
    'hover a capability card to feel the interaction · pinch to expand',
    'selected case studies · real metrics, real receipts',
    'a selection of brands and founders i\'ve partnered with',
    'ready? let\'s build something disproportionately big',
  ];
  if (hintText) hintText.textContent = hints[index] || hints[0];

  // Trigger section-specific reveal animations
  animatePanelIn(index);
}

function animatePanelIn(index) {
  const gsap = window.gsap;
  if (!gsap) return;
  const panel = $$('.panel')[index];
  if (!panel) return;

  // Generic reveal for all non-hero panels (hero uses dedicated reveal)
  if (index === 0) return;

  const toAnimate = panel.querySelectorAll(
    '.glass, .service, .case, .quote, .cta, .glass__title, .glass__col p, .bullets li, .services__title, .services__kicker, .work__title, .work__kicker, .clients__title, .clients__kicker, .clients__sub, .contact__title, .contact__kicker, .contact__lead, .contact__meta'
  );
  gsap.fromTo(
    toAnimate,
    { y: 30, opacity: 0 },
    {
      y: 0,
      opacity: 1,
      duration: 0.8,
      ease: 'expo.out',
      stagger: 0.05,
      overwrite: true,
    },
  );
}

bus.addEventListener('section:change', (e) => {
  setActivePanel(e.detail.index);
});

/* ---------- NAV + CTA CLICKS ---------- */
navItems.forEach((btn) => {
  btn.addEventListener('click', () => {
    goToSection(parseInt(btn.dataset.section, 10));
  });
});

$$('[data-goto]').forEach((el) => {
  el.addEventListener('click', () => {
    goToSection(parseInt(el.dataset.goto, 10));
  });
});

/* ---------- CURSOR (virtual) ----------
   Two source types feed the cursor:
     - mouse:   direct, no smoothing needed (browser already smooths)
     - gesture: already filtered + rAF-lerped in gestures.js
   The renderer just writes the position straight to transform3d — no extra lerp,
   no CSS transition. That gives tight 1:1 feedback for both inputs.
--------------------------------------------- */
const cursorState = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
let cursorVisible = false;
let cursorSource = 'mouse';
let lastMouseMoveAt = 0;

function showCursor() {
  if (cursorVisible) return;
  cursor.classList.remove('hidden');
  cursorVisible = true;
}

window.addEventListener('pointermove', (e) => {
  // Ignore synthetic events from clicks etc. — only trust real movement
  if (e.pointerType === 'mouse' || !e.pointerType) {
    cursorState.x = e.clientX;
    cursorState.y = e.clientY;
    cursorSource = 'mouse';
    lastMouseMoveAt = performance.now();
    showCursor();
  }
});

window.addEventListener('pointerleave', () => {
  if (cursorSource === 'mouse') {
    cursor.classList.add('hidden');
    cursorVisible = false;
  }
});

// Gesture-driven cursor — overrides mouse if a gesture arrived recently
bus.addEventListener('gesture:pointer', (e) => {
  // If mouse moved in the last 800ms, let mouse keep priority
  if (performance.now() - lastMouseMoveAt < 800 && cursorSource === 'mouse') return;
  cursorState.x = e.detail.x;
  cursorState.y = e.detail.y;
  cursorSource = 'gesture';
  showCursor();
});

bus.addEventListener('gesture:state', (e) => {
  const { pinched, spread, active } = e.detail;
  cursor.classList.toggle('is-pinched', !!pinched);
  cursor.classList.toggle('is-spread', !!spread);
  // NOTE: is-hover is managed by the interval below (hit-tests DOM under pointer).
  state.gestureActive = !!active;
  gestureStatusDot?.classList.toggle('is-live', !!active);
  if (gestureMode) gestureMode.textContent = active ? 'HAND' : 'MOUSE';
  if (gestureAction) {
    if (pinched) gestureAction.textContent = 'pinch';
    else if (spread) gestureAction.textContent = 'spread';
    else gestureAction.textContent = active ? 'tracking' : 'idle';
  }
});

// Direct 1:1 render — gestures.js and mouse events already provide smooth values.
// Using translate3d with -50% centering baked in via half-size offset to avoid
// the extra compositing pass from nested transforms.
const CURSOR_HALF = 22; // half of .cursor width/height
function renderCursor() {
  const x = cursorState.x - CURSOR_HALF;
  const y = cursorState.y - CURSOR_HALF;
  cursor.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  requestAnimationFrame(renderCursor);
}
requestAnimationFrame(renderCursor);

/* ---------- HOVER DETECTION for interactive elements ---------- */
// Elements under the cursor emit a "hovered" gesture state so the ring scales up.
const hoverSelectors = 'button, a, .service, .case, .cta, .hud__nav-item, .btn';

function isOverInteractive(x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return false;
  return !!el.closest(hoverSelectors);
}

setInterval(() => {
  const over = isOverInteractive(cursorState.x, cursorState.y);
  cursor.classList.toggle('is-hover', over && !cursor.classList.contains('is-pinched'));
}, 100);

/* ---------- CLOCK ---------- */
function tickClock() {
  if (!clockEl) return;
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  clockEl.textContent = `${hh}:${mm}:${ss}`;
}
setInterval(tickClock, 1000);
tickClock();

/* ---------- MAGNETIC HOVER for buttons and cards ---------- */
// Subtle magnetic pull towards the cursor for premium feel.
function bindMagnetic(selector, strength = 0.25) {
  $$(selector).forEach((el) => {
    let rect = null;
    el.addEventListener('pointerenter', () => { rect = el.getBoundingClientRect(); });
    el.addEventListener('pointermove', (e) => {
      if (!rect) rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = (e.clientX - cx) * strength;
      const dy = (e.clientY - cy) * strength;
      el.style.transform = `translate(${dx}px, ${dy}px)`;
    });
    el.addEventListener('pointerleave', () => {
      el.style.transform = '';
      rect = null;
    });
  });
}

// Defer until DOM is settled
setTimeout(() => {
  bindMagnetic('.btn', 0.18);
  bindMagnetic('.cta__arrow', 0.3);
}, 600);

/* ---------- GESTURE STATUS DEFAULTS ---------- */
// Ensure HUD shows MOUSE mode if gestures never activate
if (gestureMode) gestureMode.textContent = 'MOUSE';
if (gestureAction) gestureAction.textContent = 'idle';

/* ---------- BUTTONS that toggle audio ---------- */
const audioToggle = $('#audio-toggle');
audioToggle?.addEventListener('click', () => {
  bus.dispatchEvent(new CustomEvent('audio:toggle'));
});

bus.addEventListener('audio:state', (e) => {
  audioToggle?.classList.toggle('is-muted', !e.detail.playing);
  audioToggle?.style.setProperty('opacity', e.detail.playing ? '1' : '0.5');
});

/* ---------- TUTORIAL ---------- */
function showTutorial() {
  if (!tutorial) return;
  tutorial.classList.remove('hidden');
}
function hideTutorial() {
  if (!tutorial) return;
  tutorial.style.animation = 'none';
  tutorial.style.transition = 'opacity 0.4s';
  tutorial.style.opacity = '0';
  setTimeout(() => {
    tutorial.classList.add('hidden');
    tutorial.style.opacity = '';
    tutorial.style.animation = '';
  }, 420);
}
tutorialClose?.addEventListener('click', hideTutorial);
tutorialGotIt?.addEventListener('click', hideTutorial);
// Dismiss on escape or clicking the backdrop
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && tutorial && !tutorial.classList.contains('hidden')) {
    hideTutorial();
  }
  if (e.key === '?' || e.key === 'h' || e.key === 'H') {
    showTutorial();
  }
});
tutorial?.addEventListener('click', (e) => {
  if (e.target === tutorial) hideTutorial();
});

/* ---------- HELP BADGE ---------- */
helpBadge?.addEventListener('click', showTutorial);

/* ---------- TOAST ---------- */
let toastTimer = null;
function showToast(message, kind = 'info', duration = 5000) {
  if (!toast) return;
  toast.classList.remove('toast--warn', 'toast--error', 'toast--success');
  if (kind === 'warn') toast.classList.add('toast--warn');
  else if (kind === 'error') toast.classList.add('toast--error');
  else if (kind === 'success') toast.classList.add('toast--success');
  if (toastMsg) toastMsg.textContent = message;
  toast.classList.remove('hidden');
  requestAnimationFrame(() => toast.classList.add('is-visible'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => toast.classList.add('hidden'), 400);
  }, duration);
}

bus.addEventListener('toast', (e) => {
  showToast(e.detail.message, e.detail.kind || 'info', e.detail.duration || 5000);
});

/* ---------- GESTURE FIRED FEEDBACK ---------- */
// Flash the status HUD item whenever a gesture action fires so user sees it registered.
bus.addEventListener('gesture:fired', (e) => {
  const el = gestureStatusDot;
  if (!el) return;
  el.classList.remove('is-pulse');
  // force reflow to restart animation
  void el.offsetWidth;
  el.classList.add('is-pulse');
  setTimeout(() => el.classList.remove('is-pulse'), 400);

  if (gestureAction && e.detail?.action) {
    gestureAction.textContent = e.detail.action;
    setTimeout(() => {
      if (gestureAction.textContent === e.detail.action) {
        gestureAction.textContent = state.gestureActive ? 'tracking' : 'idle';
      }
    }, 900);
  }
});

/* ---------- GESTURE ONLINE TOAST ---------- */
let gestureOnlineOnce = false;
bus.addEventListener('gesture:state', (e) => {
  if (e.detail.active && !gestureOnlineOnce) {
    gestureOnlineOnce = true;
    showToast('Hand tracking online — move your hand up/down in the camera frame to scroll', 'success', 5000);
  }
});

/* ---------- DWELL-SCROLL PROGRESS ---------- */
const zoneTop = $('#zone-top');
const zoneBottom = $('#zone-bottom');
bus.addEventListener('gesture:dwell', (e) => {
  const { zone, progress } = e.detail;
  const topFill = zoneTop?.querySelector('.gesture__zone-fill');
  const botFill = zoneBottom?.querySelector('.gesture__zone-fill');

  zoneTop?.classList.toggle('is-active', zone === 'top');
  zoneBottom?.classList.toggle('is-active', zone === 'bottom');

  if (topFill) topFill.style.transform = `scaleY(${zone === 'top' ? progress : 0})`;
  if (botFill) botFill.style.transform = `scaleY(${zone === 'bottom' ? progress : 0})`;
});

/* ---------- INITIAL PANEL ---------- */
setActivePanel(0);
