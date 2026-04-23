/* =====================================================================
   RB / SPATIAL PORTFOLIO — BOOTSTRAP
   Final wiring: ensures load order is sane, catches errors, exposes debug.
   ===================================================================== */

import { bus, state } from './main.js';

// --- Debug handle (open DevTools and poke `RB`) ---
window.RB = {
  bus,
  state,
  goto: (i) => window.__goToSection?.(i),
  version: '1.0.0',
};

// --- Global error surfacing — never fail silently in production preview ---
window.addEventListener('error', (e) => {
  console.error('[RB] runtime error:', e.error || e.message);
});

window.addEventListener('unhandledrejection', (e) => {
  console.error('[RB] unhandled rejection:', e.reason);
});

// --- First paint console banner ---
console.log(
  '%cRB // SPATIAL PORTFOLIO%c v1.0.0\n' +
  '%cArchitected for founders who refuse mediocrity. Type RB.goto(0..5) to navigate.',
  'color: #38f0ff; font-weight: 700; letter-spacing: 0.15em;',
  'color: #6ef6c1; font-weight: 500;',
  'color: #8ca0c8; font-size: 11px;'
);
