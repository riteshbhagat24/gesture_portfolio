# RB // Spatial Portfolio

An ultra-premium, interactive 3D portfolio experience for Ritesh Bhagat — AI-Driven Growth Architect.

Built as a zero-build-step static site: open the folder in a static server and it just runs.

## Stack

- **Three.js** (0.160) — WebGL 3D environment, particles, shader backdrop, glass/holographic materials
- **MediaPipe Hands** — real-time hand landmark tracking in the browser
- **GSAP** — UI choreography
- **Web Audio API** — procedural ambient drone + interaction blips (no audio files shipped)
- Vanilla HTML/CSS/JS, ES modules via CDN import map

## Gesture controls

| Gesture | Action |
|---|---|
| Index finger | Move the virtual cursor |
| Thumb + index pinch | Click whatever is under the cursor |
| Hand swipe (L/R or U/D) | Navigate to next/previous section |
| Spread fingers | Expand / zoom state |

Mouse, scroll, arrow keys, and touch swipe all work as fallbacks.

## File layout

```
.
├── index.html         # Single-page shell
├── css/
│   └── style.css      # Design system — glass, neon, motion, responsive
├── js/
│   ├── main.js        # Three.js scene: camera, lighting, sections, particles
│   ├── ui.js          # Boot, entry, nav, panel reveals, counters, cursor
│   ├── gestures.js    # MediaPipe Hands → pointer/click/swipe/spread
│   ├── audio.js       # Ambient drone + interaction blips
│   └── bootstrap.js   # Final wiring + debug handle (window.RB)
├── netlify.toml       # Netlify deploy config (camera permissions)
└── vercel.json        # Vercel deploy config (camera permissions)
```

## Local dev

Any static server works. Examples:

```bash
# Python 3
python -m http.server 8000

# Node (if you have npx)
npx serve .

# Then open http://localhost:8000
```

Camera access requires `localhost` or HTTPS.

## Deploy

- **Netlify**: drag the folder onto app.netlify.com/drop — done.
- **Vercel**: `vercel --prod` from the folder, or push to a repo and import.

Both are zero-config thanks to the included `netlify.toml` / `vercel.json`.

## Browser support

- Chrome / Edge: full experience (including gestures)
- Safari: full visual + audio; gestures work on Tech Preview; older Safari falls back to mouse
- Firefox: full visual; MediaPipe may be slower — gestures work but at lower FPS
- Mobile: reduced quality + mouse/touch only (camera preview is too small for reliable pinch)

## Debug

Open DevTools and poke the global:

```js
RB.goto(3)    // jump to WORK section
RB.state      // inspect app state
RB.bus        // the event bus
```

## Customization notes

- Replace copy in `index.html` — all content lives there
- Accent palette in `css/style.css` under `:root` (cyan, electric, violet, magenta)
- Section poses (camera positions) in `js/main.js` → `SECTION_POSES` array
- Particle density in `js/main.js` → `PARTICLE_COUNT`
