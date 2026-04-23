/* =====================================================================
   RB / SPATIAL PORTFOLIO — 3D SCENE
   Three.js environment with floating UI panels, particle field,
   ambient lighting, and smooth camera transitions between sections.
   ===================================================================== */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/* ---------- EVENT BUS (simple pub/sub shared across modules) ---------- */
export const bus = new EventTarget();

/* ---------- APP STATE ---------- */
export const state = {
  currentSection: 0,
  sectionCount: 6,
  transitioning: false,
  mouseNormalized: { x: 0, y: 0 },
  pointer: { x: window.innerWidth / 2, y: window.innerHeight / 2 },
  gestureActive: false,
  quality: 'high', // 'high' | 'medium' | 'low'
};

/* ---------- SCENE CONFIG ---------- */
// Section poses in 3D world space. Camera glides between these.
// Each pose is the camera position + where it looks at.
const SECTION_POSES = [
  // 00 HERO — looking into the depth of space
  { pos: [0, 0, 7], look: [0, 0, 0], fog: 0.02 },
  // 01 ABOUT — drift right and forward
  { pos: [10, 1, 6], look: [14, 0, -2], fog: 0.025 },
  // 02 SERVICES — lift up, look at floating cards
  { pos: [22, 4, 8], look: [28, 2, 2], fog: 0.02 },
  // 03 WORK — descend into portfolio grid
  { pos: [38, -1, 6], look: [42, -2, 0], fog: 0.028 },
  // 04 CLIENTS — orbit sphere center
  { pos: [52, 2, 10], look: [56, 0, 0], fog: 0.025 },
  // 05 CONTACT — cinematic pull-back
  { pos: [68, 1, 9], look: [72, 0, -2], fog: 0.018 },
];

// World anchors for content (where floating rings / focal points live)
const SECTION_ANCHORS = SECTION_POSES.map((p) => new THREE.Vector3(...p.look));

/* ---------- RENDERER ---------- */
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x030509, 1);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.outputColorSpace = THREE.SRGBColorSpace;

/* ---------- SCENE + CAMERA ---------- */
const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0x030509, 0.02);

const camera = new THREE.PerspectiveCamera(
  55,
  window.innerWidth / window.innerHeight,
  0.1,
  400,
);
camera.position.set(...SECTION_POSES[0].pos);
camera.lookAt(...SECTION_POSES[0].look);

/* ---------- LIGHTING ---------- */
// Subtle environment for PBR reflections on glass materials.
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(renderer), 0.05).texture;

const hemi = new THREE.HemisphereLight(0x88ccff, 0x0a0a1a, 0.5);
scene.add(hemi);

const keyLight = new THREE.PointLight(0x38f0ff, 2.4, 60, 2);
keyLight.position.set(0, 4, 6);
scene.add(keyLight);

const fillLight = new THREE.PointLight(0x8b5cff, 1.5, 50, 2);
fillLight.position.set(-6, -2, 4);
scene.add(fillLight);

const rimLight = new THREE.PointLight(0x6ef6c1, 1.2, 40, 2);
rimLight.position.set(8, 6, -4);
scene.add(rimLight);

// Section-attached lights follow the camera focus
const sectionLights = SECTION_ANCHORS.map((anchor, i) => {
  const hue = [0x38f0ff, 0x6ef6c1, 0x8b5cff, 0xff4fd8, 0xffb347, 0x38f0ff][i];
  const l = new THREE.PointLight(hue, 1.8, 30, 2);
  l.position.copy(anchor).add(new THREE.Vector3(0, 2, 3));
  scene.add(l);
  return l;
});

/* ---------- DEEP SPACE BACKDROP ---------- */
// Gradient sphere shell giving a sense of atmosphere.
(() => {
  const geo = new THREE.SphereGeometry(200, 32, 32);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec3 vPos;
      void main() {
        vPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vPos;
      uniform float uTime;
      void main() {
        float h = normalize(vPos).y;
        vec3 top = vec3(0.015, 0.02, 0.04);
        vec3 horizon = vec3(0.04, 0.08, 0.16);
        vec3 bottom = vec3(0.0, 0.015, 0.03);
        vec3 color = mix(bottom, horizon, smoothstep(-0.5, 0.1, h));
        color = mix(color, top, smoothstep(0.1, 0.9, h));

        // subtle nebula tint cycling
        float pulse = 0.5 + 0.5 * sin(uTime * 0.1);
        color += vec3(0.02, 0.04, 0.1) * pulse * smoothstep(-0.2, 0.6, h);

        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  scene.add(mesh);
  scene.userData.backdrop = mat;
})();

/* ---------- PARTICLE FIELD ---------- */
// Main atmospheric starfield — instanced points with reactive behaviour.
const PARTICLE_COUNT = 2600;
let particles;
(() => {
  const positions = new Float32Array(PARTICLE_COUNT * 3);
  const sizes = new Float32Array(PARTICLE_COUNT);
  const phases = new Float32Array(PARTICLE_COUNT);
  const colors = new Float32Array(PARTICLE_COUNT * 3);

  const palette = [
    new THREE.Color(0x38f0ff),
    new THREE.Color(0x6ef6c1),
    new THREE.Color(0x8b5cff),
    new THREE.Color(0xffffff),
  ];

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    // Spread particles along the section corridor (X axis) with vertical noise.
    const x = -10 + Math.random() * 100;
    const y = (Math.random() - 0.5) * 40;
    const z = -30 + Math.random() * 40;
    positions[i * 3] = x;
    positions[i * 3 + 1] = y;
    positions[i * 3 + 2] = z;
    sizes[i] = Math.random() * 0.06 + 0.01;
    phases[i] = Math.random() * Math.PI * 2;

    const c = palette[Math.floor(Math.random() * palette.length)];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(sizes, 1));
  geo.setAttribute('phase', new THREE.BufferAttribute(phases, 1));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: renderer.getPixelRatio() },
      uPointer: { value: new THREE.Vector2(0, 0) },
    },
    vertexShader: /* glsl */`
      attribute float size;
      attribute float phase;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform vec2 uPointer;
      void main() {
        vColor = color;
        vec3 p = position;

        // gentle drift & twinkle
        p.y += sin(uTime * 0.3 + phase) * 0.2;
        p.x += cos(uTime * 0.2 + phase) * 0.1;

        vec4 mv = modelViewMatrix * vec4(p, 1.0);

        // reactive push away from virtual cursor in screen space
        vec4 projected = projectionMatrix * mv;
        vec2 ndc = projected.xy / projected.w;
        vec2 dir = ndc - uPointer;
        float d = length(dir);
        float push = smoothstep(0.5, 0.0, d) * 0.25;
        mv.xy += normalize(dir + 0.0001) * push;

        gl_Position = projectionMatrix * mv;
        gl_PointSize = size * 420.0 * uPixelRatio / -mv.z;

        vAlpha = 0.5 + 0.5 * sin(uTime * 1.8 + phase * 3.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        float a = smoothstep(0.5, 0.0, d);
        a *= vAlpha;
        gl_FragColor = vec4(vColor, a);
      }
    `,
    vertexColors: true,
  });

  particles = new THREE.Points(geo, mat);
  scene.add(particles);
})();

/* ---------- FLOATING RING (hero focal) ---------- */
const heroRing = new THREE.Group();
scene.add(heroRing);
(() => {
  // Multi-ring concentric structure that rotates independently.
  const ringColors = [0x38f0ff, 0x6ef6c1, 0x8b5cff];
  ringColors.forEach((color, i) => {
    const geo = new THREE.TorusGeometry(1.2 + i * 0.3, 0.008, 12, 128);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.7 - i * 0.15,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = (Math.random() - 0.5) * Math.PI;
    mesh.rotation.y = (Math.random() - 0.5) * Math.PI;
    mesh.userData.spin = new THREE.Vector3(
      (Math.random() - 0.5) * 0.2,
      (Math.random() - 0.5) * 0.2,
      (Math.random() - 0.5) * 0.2,
    );
    heroRing.add(mesh);
  });

  // Dense sparkle arc inside the rings
  const arcGeo = new THREE.TorusGeometry(1.1, 0.002, 2, 256);
  const arcMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.4,
    blending: THREE.AdditiveBlending,
  });
  const arc = new THREE.Mesh(arcGeo, arcMat);
  heroRing.add(arc);

  heroRing.position.set(0, 0, -1);
})();

/* ---------- ABOUT: floating data crystal ---------- */
const aboutCrystal = new THREE.Group();
aboutCrystal.position.copy(SECTION_ANCHORS[1]).add(new THREE.Vector3(0, 0, -2));
scene.add(aboutCrystal);
(() => {
  // An icosahedron wireframe with an inner glowing core.
  const geo = new THREE.IcosahedronGeometry(1.3, 1);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x38f0ff,
    wireframe: true,
    transparent: true,
    opacity: 0.35,
  });
  const wire = new THREE.Mesh(geo, mat);
  aboutCrystal.add(wire);

  const coreGeo = new THREE.IcosahedronGeometry(0.7, 0);
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1a2a,
    metalness: 0.8,
    roughness: 0.15,
    transmission: 0.6,
    thickness: 1.2,
    ior: 1.4,
    emissive: 0x1d3a55,
    emissiveIntensity: 0.6,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  aboutCrystal.add(core);

  // Thin orbiting ring
  const ringGeo = new THREE.TorusGeometry(1.8, 0.005, 8, 120);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x6ef6c1,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = Math.PI / 3;
  aboutCrystal.add(ring);

  aboutCrystal.userData = { wire, core, ring };
})();

/* ---------- SERVICES: 4 floating cards with holographic material ---------- */
const servicesGroup = new THREE.Group();
servicesGroup.position.copy(SECTION_ANCHORS[2]);
scene.add(servicesGroup);
(() => {
  const cardDefs = [
    { label: 'PERF', color: 0x38f0ff, offset: [-2.4, 0.8, -1] },
    { label: 'SEO+GEO', color: 0x6ef6c1, offset: [2.4, 0.8, -1] },
    { label: 'AI OPS', color: 0x8b5cff, offset: [-2.4, -0.8, -1] },
    { label: 'WEB', color: 0xff4fd8, offset: [2.4, -0.8, -1] },
  ];

  cardDefs.forEach((def) => {
    const group = new THREE.Group();
    group.position.set(...def.offset);

    // Glass plane
    const planeGeo = new THREE.PlaneGeometry(2, 1.4);
    const planeMat = new THREE.MeshPhysicalMaterial({
      color: 0x0a1220,
      metalness: 0.2,
      roughness: 0.1,
      transmission: 0.85,
      thickness: 0.3,
      ior: 1.5,
      transparent: true,
      opacity: 0.85,
      emissive: def.color,
      emissiveIntensity: 0.15,
      side: THREE.DoubleSide,
    });
    const plane = new THREE.Mesh(planeGeo, planeMat);
    group.add(plane);

    // Neon border
    const edges = new THREE.EdgesGeometry(planeGeo);
    const edgeMat = new THREE.LineBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.9,
    });
    const edgeMesh = new THREE.LineSegments(edges, edgeMat);
    group.add(edgeMesh);

    // Inner light bar
    const barGeo = new THREE.PlaneGeometry(1.6, 0.02);
    const barMat = new THREE.MeshBasicMaterial({
      color: def.color,
      transparent: true,
      opacity: 0.8,
      blending: THREE.AdditiveBlending,
    });
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.y = -0.45;
    bar.position.z = 0.01;
    group.add(bar);

    group.userData = {
      basePos: group.position.clone(),
      floatPhase: Math.random() * Math.PI * 2,
      color: def.color,
    };
    servicesGroup.add(group);
  });
})();

/* ---------- WORK: grid of interactive portfolio tiles ---------- */
const workGroup = new THREE.Group();
workGroup.position.copy(SECTION_ANCHORS[3]);
scene.add(workGroup);
(() => {
  // 2x2 grid of holographic rectangles, each tilted slightly.
  const positions = [
    [-1.6, 0.9, 0],
    [1.6, 0.9, 0],
    [-1.6, -0.9, 0],
    [1.6, -0.9, 0],
  ];
  const colors = [0x38f0ff, 0x6ef6c1, 0x8b5cff, 0xff4fd8];

  positions.forEach((p, i) => {
    const group = new THREE.Group();
    group.position.set(...p);

    const geo = new THREE.PlaneGeometry(2.6, 1.5, 1, 1);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x0a1222,
      metalness: 0.3,
      roughness: 0.2,
      transmission: 0.7,
      thickness: 0.4,
      ior: 1.45,
      emissive: colors[i],
      emissiveIntensity: 0.12,
      transparent: true,
      opacity: 0.9,
    });
    const mesh = new THREE.Mesh(geo, mat);
    group.add(mesh);

    // Accent strip
    const strip = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4, 0.03),
      new THREE.MeshBasicMaterial({
        color: colors[i],
        transparent: true,
        opacity: 0.9,
        blending: THREE.AdditiveBlending,
      }),
    );
    strip.position.set(0, 0.6, 0.02);
    group.add(strip);

    // Edge lines
    const edges = new THREE.EdgesGeometry(geo);
    const edgeMat = new THREE.LineBasicMaterial({
      color: colors[i],
      transparent: true,
      opacity: 0.5,
    });
    const line = new THREE.LineSegments(edges, edgeMat);
    group.add(line);

    group.userData = {
      basePos: group.position.clone(),
      phase: Math.random() * Math.PI * 2,
      color: colors[i],
    };
    workGroup.add(group);
  });
})();

/* ---------- CLIENTS: orbiting logo nodes ---------- */
const clientsGroup = new THREE.Group();
clientsGroup.position.copy(SECTION_ANCHORS[4]);
scene.add(clientsGroup);
(() => {
  const NODE_COUNT = 14;
  const nodes = [];
  for (let i = 0; i < NODE_COUNT; i++) {
    const angle = (i / NODE_COUNT) * Math.PI * 2;
    const radius = 3 + Math.random() * 1.5;
    const y = (Math.random() - 0.5) * 2;

    const size = 0.22 + Math.random() * 0.12;
    const geo = new THREE.BoxGeometry(size, size * 0.66, 0.05);
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x1a2840,
      metalness: 0.6,
      roughness: 0.2,
      emissive: i % 3 === 0 ? 0x38f0ff : (i % 3 === 1 ? 0x6ef6c1 : 0x8b5cff),
      emissiveIntensity: 0.4,
    });
    const box = new THREE.Mesh(geo, mat);
    box.position.set(
      Math.cos(angle) * radius,
      y,
      Math.sin(angle) * radius,
    );
    box.userData = { baseAngle: angle, radius, yOffset: y };
    clientsGroup.add(box);
    nodes.push(box);
  }

  // Central pulsing sphere
  const coreGeo = new THREE.SphereGeometry(0.5, 32, 32);
  const coreMat = new THREE.MeshPhysicalMaterial({
    color: 0x0a1828,
    metalness: 0.5,
    roughness: 0.2,
    transmission: 0.6,
    thickness: 1,
    emissive: 0x38f0ff,
    emissiveIntensity: 0.4,
  });
  const core = new THREE.Mesh(coreGeo, coreMat);
  clientsGroup.add(core);
  clientsGroup.userData = { nodes, core };

  // Connecting lines from core to nodes
  nodes.forEach((node) => {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      node.position.clone(),
    ]);
    const mat = new THREE.LineBasicMaterial({
      color: 0x38f0ff,
      transparent: true,
      opacity: 0.15,
    });
    clientsGroup.add(new THREE.Line(geo, mat));
  });
})();

/* ---------- CONTACT: twin portal beacon ---------- */
const contactGroup = new THREE.Group();
contactGroup.position.copy(SECTION_ANCHORS[5]);
scene.add(contactGroup);
(() => {
  const beamGeo = new THREE.CylinderGeometry(0.05, 0.05, 14, 12, 1, true);
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(0x38f0ff) },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform float uTime;
      uniform vec3 uColor;
      void main() {
        float mid = 1.0 - abs(vUv.x - 0.5) * 2.0;
        float vert = smoothstep(0.0, 0.2, vUv.y) * smoothstep(1.0, 0.4, vUv.y);
        float pulse = 0.5 + 0.5 * sin(uTime * 1.5 + vUv.y * 10.0);
        float a = mid * vert * (0.5 + 0.5 * pulse);
        gl_FragColor = vec4(uColor, a * 0.8);
      }
    `,
  });

  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.y = 0;
  contactGroup.add(beam);

  // Base disk
  const diskGeo = new THREE.RingGeometry(0.8, 2.2, 64);
  const diskMat = new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform float uTime;
      void main() {
        float r = length(vUv - 0.5);
        float ring = smoothstep(0.45, 0.5, r) - smoothstep(0.5, 0.55, r);
        float pulse = 0.5 + 0.5 * sin(uTime * 2.0 - r * 20.0);
        vec3 col = mix(vec3(0.22, 0.94, 1.0), vec3(0.43, 0.96, 0.76), pulse);
        gl_FragColor = vec4(col, (0.3 + ring * 0.7) * pulse);
      }
    `,
  });
  const disk = new THREE.Mesh(diskGeo, diskMat);
  disk.rotation.x = -Math.PI / 2;
  disk.position.y = -2.2;
  contactGroup.add(disk);

  contactGroup.userData = { beam: beamMat, disk: diskMat };
})();

/* ---------- CAMERA TRANSITIONS ----------
   Anim state:
     anchor*   — the pose the camera is actively being driven toward
                 (interpolated by GSAP during a section change)
     currentLook — where the camera is currently looking (lerped per frame)
   The render loop then adds a small parallax offset on top so the view has
   life even when the section isn't changing.
------------------------------------------ */
const anchorCamPos = new THREE.Vector3().copy(camera.position);
const anchorLook = new THREE.Vector3(...SECTION_POSES[0].look);
const currentLook = new THREE.Vector3(...SECTION_POSES[0].look);
const parallaxOffset = new THREE.Vector3();

let activeTween = null;

export function goToSection(index, { instant = false } = {}) {
  index = Math.max(0, Math.min(SECTION_POSES.length - 1, index));
  if (index === state.currentSection && !instant) return;

  state.currentSection = index;
  state.transitioning = true;

  const pose = SECTION_POSES[index];
  const targetPos = new THREE.Vector3(...pose.pos);
  const targetLook = new THREE.Vector3(...pose.look);

  // Kill any in-flight tween to avoid stacking
  if (activeTween) {
    activeTween.forEach((t) => t.kill && t.kill());
    activeTween = null;
  }

  const gsap = window.gsap;
  if (instant || !gsap) {
    anchorCamPos.copy(targetPos);
    anchorLook.copy(targetLook);
    if (instant) {
      camera.position.copy(targetPos);
      currentLook.copy(targetLook);
      camera.lookAt(currentLook);
    }
    scene.fog.density = pose.fog;
  } else {
    // Cinematic ease — the camera sweeps to the new pose with a gentle
    // acceleration and deceleration that feels like a film camera move.
    const DURATION = 1.35;
    activeTween = [
      gsap.to(anchorCamPos, {
        x: targetPos.x,
        y: targetPos.y,
        z: targetPos.z,
        duration: DURATION,
        ease: 'power3.inOut',
      }),
      gsap.to(anchorLook, {
        x: targetLook.x,
        y: targetLook.y,
        z: targetLook.z,
        duration: DURATION,
        ease: 'power3.inOut',
      }),
      gsap.to(scene.fog, {
        density: pose.fog,
        duration: DURATION,
        ease: 'power2.inOut',
      }),
    ];
  }

  bus.dispatchEvent(new CustomEvent('section:change', { detail: { index } }));
  setTimeout(() => { state.transitioning = false; }, 1400);
}

// Nav buttons listen through ui.js but expose goToSection globally for convenience
window.__goToSection = goToSection;

/* ---------- POINTER / MOUSE INPUT ---------- */
window.addEventListener('pointermove', (e) => {
  state.pointer.x = e.clientX;
  state.pointer.y = e.clientY;
  state.mouseNormalized.x = (e.clientX / window.innerWidth) * 2 - 1;
  state.mouseNormalized.y = -((e.clientY / window.innerHeight) * 2 - 1);
  if (particles) {
    particles.material.uniforms.uPointer.value.set(
      state.mouseNormalized.x,
      state.mouseNormalized.y,
    );
  }
});

/* ---------- SECTION NAVIGATION (scroll / keys / wheel) ---------- */
let wheelAccum = 0;
let wheelLock = false;

window.addEventListener('wheel', (e) => {
  if (wheelLock) return;
  wheelAccum += e.deltaY;
  const THRESHOLD = 120;
  if (Math.abs(wheelAccum) > THRESHOLD) {
    const dir = Math.sign(wheelAccum);
    wheelAccum = 0;
    wheelLock = true;
    goToSection(state.currentSection + dir);
    setTimeout(() => { wheelLock = false; }, 900);
  }
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === ' ') {
    e.preventDefault();
    goToSection(state.currentSection + 1);
  } else if (e.key === 'ArrowUp' || e.key === 'PageUp') {
    e.preventDefault();
    goToSection(state.currentSection - 1);
  } else if (e.key === 'Home') {
    goToSection(0);
  } else if (e.key === 'End') {
    goToSection(SECTION_POSES.length - 1);
  }
});

// Touch swipe
let touchStartY = 0;
window.addEventListener('touchstart', (e) => {
  touchStartY = e.touches[0].clientY;
}, { passive: true });
window.addEventListener('touchend', (e) => {
  const dy = touchStartY - e.changedTouches[0].clientY;
  if (Math.abs(dy) > 60) {
    goToSection(state.currentSection + (dy > 0 ? 1 : -1));
  }
}, { passive: true });

// Gesture-to-nav bridge
bus.addEventListener('gesture:swipe', (e) => {
  const dir = e.detail.direction; // 'up' | 'down' | 'left' | 'right'
  if (dir === 'up' || dir === 'left') goToSection(state.currentSection + 1);
  else if (dir === 'down' || dir === 'right') goToSection(state.currentSection - 1);
});

/* ---------- RESIZE ---------- */
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
});

/* ---------- QUALITY ADAPTATION ---------- */
(() => {
  // If running on a low-end device, knock down pixel ratio + particle count.
  const nav = navigator;
  const lowMem = nav.deviceMemory && nav.deviceMemory <= 4;
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent);
  if (lowMem || mobile) {
    state.quality = 'medium';
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    if (particles) {
      particles.geometry.setDrawRange(0, Math.floor(PARTICLE_COUNT * 0.5));
    }
  }
})();

/* ---------- RENDER LOOP ---------- */
const clock = new THREE.Clock();
let lastFrameTs = performance.now();
let fpsAccum = 0;
let fpsFrames = 0;

function lerp(a, b, t) { return a + (b - a) * t; }

function tick() {
  const t = clock.getElapsedTime();
  const dt = clock.getDelta();

  // FPS tracking (smoothed)
  const now = performance.now();
  const elapsed = now - lastFrameTs;
  lastFrameTs = now;
  fpsAccum += 1000 / elapsed;
  fpsFrames++;
  if (fpsFrames >= 30) {
    const fps = fpsAccum / fpsFrames;
    fpsAccum = 0;
    fpsFrames = 0;
    const el = document.getElementById('fps-counter');
    if (el) el.textContent = `${Math.round(fps)} FPS`;
  }

  // Parallax drift based on pointer — adds a subtle "alive" feel on top of
  // whatever the GSAP tween is doing to the anchor.
  const parallaxStrength = state.gestureActive ? 0.5 : 0.3;
  parallaxOffset.x = lerp(parallaxOffset.x, state.mouseNormalized.x * parallaxStrength, 0.05);
  parallaxOffset.y = lerp(parallaxOffset.y, state.mouseNormalized.y * parallaxStrength, 0.05);

  // Camera follows the anchor (GSAP-animated during section changes) plus parallax.
  camera.position.x = anchorCamPos.x + parallaxOffset.x;
  camera.position.y = anchorCamPos.y + parallaxOffset.y;
  camera.position.z = anchorCamPos.z;

  // Look target has a tiny follow lag for a filmic feel — the camera body moves,
  // then its gaze settles on the target a hair later.
  currentLook.x = lerp(currentLook.x, anchorLook.x, 0.12);
  currentLook.y = lerp(currentLook.y, anchorLook.y, 0.12);
  currentLook.z = lerp(currentLook.z, anchorLook.z, 0.12);
  camera.lookAt(currentLook);

  // Animate hero rings
  heroRing.children.forEach((child) => {
    if (child.userData.spin) {
      child.rotation.x += child.userData.spin.x * dt;
      child.rotation.y += child.userData.spin.y * dt;
      child.rotation.z += child.userData.spin.z * dt;
    }
  });
  heroRing.rotation.z = Math.sin(t * 0.2) * 0.1;
  heroRing.position.y = Math.sin(t * 0.6) * 0.08;

  // About crystal
  if (aboutCrystal.userData.wire) {
    aboutCrystal.userData.wire.rotation.y += dt * 0.2;
    aboutCrystal.userData.wire.rotation.x += dt * 0.1;
    aboutCrystal.userData.core.rotation.y -= dt * 0.4;
    aboutCrystal.userData.ring.rotation.z += dt * 0.3;
    aboutCrystal.position.y = SECTION_ANCHORS[1].y + Math.sin(t * 0.5) * 0.1;
  }

  // Services float
  servicesGroup.children.forEach((card) => {
    if (card.userData.basePos) {
      card.position.y = card.userData.basePos.y + Math.sin(t * 0.8 + card.userData.floatPhase) * 0.08;
      card.rotation.y = Math.sin(t * 0.4 + card.userData.floatPhase) * 0.08;
    }
  });

  // Work tiles subtle drift
  workGroup.children.forEach((tile) => {
    if (tile.userData.basePos) {
      tile.position.z = Math.sin(t * 0.7 + tile.userData.phase) * 0.15;
      tile.rotation.x = Math.sin(t * 0.3 + tile.userData.phase) * 0.05;
      tile.rotation.y = Math.cos(t * 0.4 + tile.userData.phase) * 0.05;
    }
  });

  // Clients orbit
  if (clientsGroup.userData.nodes) {
    clientsGroup.rotation.y += dt * 0.08;
    clientsGroup.userData.nodes.forEach((node, i) => {
      const angle = node.userData.baseAngle + t * (0.15 + i * 0.01);
      node.position.x = Math.cos(angle) * node.userData.radius;
      node.position.z = Math.sin(angle) * node.userData.radius;
      node.position.y = node.userData.yOffset + Math.sin(t * 0.5 + i) * 0.15;
      node.rotation.y += dt * 0.5;
    });
    if (clientsGroup.userData.core) {
      clientsGroup.userData.core.scale.setScalar(1 + Math.sin(t * 1.2) * 0.08);
    }
  }

  // Contact beam
  if (contactGroup.userData.beam) {
    contactGroup.userData.beam.uniforms.uTime.value = t;
    contactGroup.userData.disk.uniforms.uTime.value = t;
    contactGroup.rotation.y += dt * 0.05;
  }

  // Particle system
  if (particles) {
    particles.material.uniforms.uTime.value = t;
  }

  // Backdrop
  if (scene.userData.backdrop) {
    scene.userData.backdrop.uniforms.uTime.value = t;
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

// Expose a few things for other modules
export { scene, camera, renderer, SECTION_POSES, SECTION_ANCHORS };

// Kick off the loop immediately — boot screen will fade before content reveals.
tick();
