// The only file that touches three.js. It is loaded with a dynamic import from the .web.tsx
// components, so none of it is in the first download. One scene is live at a time: opening
// another closes the current one and leaves a still picture in its place.
import {
  BufferAttribute,
  BufferGeometry,
  CircleGeometry,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  LatheGeometry,
  Material,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PointLight,
  Raycaster,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  WebGLRenderer,
} from 'three';

import type { Muscle } from '@/lib/exercises';
import { colors } from '@/theme/tokens';
import { FACING, REGIONS } from './body-regions';
import { levelColor, SKIN as SKIN_HEX } from './tint';

const MAX_DPR = 2;

type Options = { reducedMotion: boolean; onReady: () => void; onLost: () => void };
type View = { scene: Scene; camera: PerspectiveCamera; resize?: (w: number, h: number) => void; tick: (dt: number) => boolean; dispose?: () => void };
export type Handle = { close: () => void };

// ---- Stage: canvas, renderer and on-demand frames --------------------------------------

let live: { close: () => void } | null = null;

function openStage(host: HTMLElement, view: View, { reducedMotion, onReady, onLost }: Options) {
  live?.close();

  const canvas = document.createElement('canvas');
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', opacity: '0' });
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('webgl2', { alpha: true, antialias: true, depth: true, stencil: false, powerPreference: 'low-power' });
  // The caller then shows the flat version.
  if (!context) throw new Error('WebGL is not available');
  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: true });
  host.appendChild(canvas);

  const returning = host.querySelector('[data-still]') !== null;
  if (!returning && !reducedMotion) canvas.style.transition = 'opacity 260ms ease-out';

  let frame = 0;
  let last = 0;
  let closed = false;
  let ready = false;

  function draw(now: number) {
    frame = 0;
    const dt = last ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
    const more = view.tick(dt);
    renderer.render(view.scene, view.camera);
    last = more ? now : 0;
    if (more) invalidate();
  }
  /** Asks for one frame; frames only continue while something is still moving. */
  function invalidate() {
    if (!frame && ready && !closed) frame = requestAnimationFrame(draw);
  }

  function fit() {
    const w = host.clientWidth;
    const h = host.clientHeight;
    if (!w || !h) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    renderer.setSize(w, h, false);
    view.camera.aspect = w / h;
    view.resize?.(w, h);
    view.camera.updateProjectionMatrix();
    // Resizing clears the canvas, so redraw before the browser paints.
    if (ready) renderer.render(view.scene, view.camera);
  }
  const observer = new ResizeObserver(fit);

  function teardown(keepStill: boolean) {
    if (closed) return;
    closed = true;
    if (live === stage) live = null;
    cancelAnimationFrame(frame);
    observer.disconnect();
    canvas.removeEventListener('webglcontextlost', lost);
    if (keepStill && ready && canvas.width) {
      renderer.render(view.scene, view.camera);
      const still = document.createElement('canvas');
      still.width = canvas.width;
      still.height = canvas.height;
      still.getContext('2d')?.drawImage(canvas, 0, 0);
      still.style.cssText = canvas.style.cssText;
      still.style.pointerEvents = 'none';
      still.dataset.still = '';
      host.querySelectorAll('[data-still]').forEach((x) => x.remove());
      host.appendChild(still);
    }
    canvas.remove();
    view.dispose?.();
    view.scene.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      o.geometry.dispose();
      for (const m of ([] as Material[]).concat(o.material)) m.dispose();
    });
    renderer.dispose();
    if (!renderer.getContext().isContextLost()) renderer.forceContextLoss();
  }
  function lost(e: Event) {
    e.preventDefault();
    teardown(false);
    onLost();
  }
  const stage = { close: () => teardown(true), invalidate, canvas, camera: view.camera };
  live = stage;
  canvas.addEventListener('webglcontextlost', lost);
  fit();
  observer.observe(host);

  // Compiling can take a moment on a phone; the placeholder stays until the first frame exists.
  renderer.compileAsync(view.scene, view.camera).then(() => {
    if (closed) return;
    ready = true;
    draw(performance.now());
    canvas.style.opacity = '1';
    host.querySelectorAll('[data-still]').forEach((x) => x.remove());
    onReady();
  });
  return stage;
}

/** Moves toward a target and settles exactly on it. */
function ease(from: number, to: number, dt: number, rate: number) {
  const next = to + (from - to) * Math.exp(-rate * dt);
  return Math.abs(next - to) < 0.0008 ? to : next;
}

// ---- Muscle figure -----------------------------------------------------------------------

export type BodyMesh = typeof import('./body-mesh');

function bytes(b64: string) {
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Undoes the difference coding (and the low/high byte split) that keeps the file small. */
function integrate<T extends Int16Array | Uint16Array>(b64: string, stride: number, make: (n: number) => T): T {
  const raw = bytes(b64);
  const n = raw.length / 2;
  const out = make(n);
  for (let k = 0, at = 0; k < stride; k++)
    for (let i = k; i < n; i += stride, at++) out[i] = (raw[at] | (raw[n + at] << 8)) + (i >= stride ? out[i - stride] : 0);
  return out;
}

/** Unpacks the generated half figure and mirrors it. */
function bodyGeometry(m: BodyMesh) {
  const n = m.vertices;
  const pos = integrate(m.position, 3, (k) => new Int16Array(k));
  const nor = new Int8Array(bytes(m.normal).buffer);
  const region = bytes(m.region);
  const edge = new Int8Array(bytes(m.edge).buffer);
  const quads = integrate(m.quads, 4, (k) => new Uint16Array(k));

  const position = new Float32Array(n * 6);
  const normal = new Int8Array(n * 6);
  const regions = new Uint8Array(n * 2);
  const edges = new Int8Array(n * 2);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) {
      const mirror = k === 0 ? -1 : 1;
      position[i * 3 + k] = pos[i * 3 + k] / 8000;
      position[(n + i) * 3 + k] = (mirror * pos[i * 3 + k]) / 8000;
      normal[i * 3 + k] = nor[i * 3 + k];
      normal[(n + i) * 3 + k] = mirror * nor[i * 3 + k];
    }
    regions[i] = regions[n + i] = region[i];
    edges[i] = edges[n + i] = edge[i];
  }
  const index = new Uint32Array(quads.length * 3);
  for (let i = 0, at = 0; i < quads.length; i += 4, at += 12) {
    const [a, b, c, d] = [quads[i], quads[i + 1], quads[i + 2], quads[i + 3]];
    index.set([a, b, c, a, c, d, n + a, n + c, n + b, n + a, n + d, n + c], at);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 3, true));
  g.setAttribute('aRegion', new BufferAttribute(regions, 1));
  g.setAttribute('aEdge', new BufferAttribute(edges, 1));
  g.setIndex(new BufferAttribute(index, 1));
  return { geometry: g, regions, edges };
}

const SKIN = new Color(SKIN_HEX);
const REST_YAW = -0.42;

export type BodyHandle = Handle & {
  setLevels: (levels: Record<Muscle, number>) => void;
  select: (m: Muscle | null, turn: boolean) => void;
  face: (side: 'front' | 'back') => void;
};

export function openBody(
  host: HTMLElement,
  mesh: BodyMesh,
  opts: Options & { levels: Record<Muscle, number>; selected: Muscle | null; pose: { yaw?: number }; onPick: (m: Muscle | null) => void; onTurn: (side: 'front' | 'back') => void }
): BodyHandle {
  const { geometry, regions, edges } = bodyGeometry(mesh);
  const uniforms = {
    uTint: { value: Array.from({ length: 11 }, () => new Color(levelColor(0))) },
    uPick: { value: new Array<number>(11).fill(0) },
    uAny: { value: 0 },
  };
  const material = new MeshStandardMaterial({ color: SKIN, roughness: 0.52, metalness: 0.12 });
  material.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float aRegion; attribute float aEdge;
        uniform vec3 uTint[11]; uniform float uPick[11];
        varying vec3 vTint; varying float vPick; varying float vEdge;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        int region = int(aRegion + 0.5);
        vTint = uTint[region]; vPick = uPick[region]; vEdge = aEdge * 0.2;`); // mm
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform float uAny;
        varying vec3 vTint; varying float vPick; varying float vEdge;`)
      .replace('#include <color_fragment>', `
        float aa = max(fwidth(vEdge) * 0.8, 0.0001);
        float panel = 1.0 - smoothstep(-aa, aa, vEdge);
        vec3 tone = mix(vTint, diffuseColor.rgb * 1.15, uAny * (1.0 - vPick) * 0.62);
        diffuseColor.rgb = mix(diffuseColor.rgb, tone, panel);
        diffuseColor.rgb *= 1.0 - 0.45 * exp(-pow((vEdge - 0.6) / 2.4, 2.0));`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += vTint * panel * vPick * 0.35;
        totalEmissiveRadiance += vec3(0.62, 0.76, 1.0) * vPick * panel * smoothstep(-2.6 - aa, -1.4, vEdge) * 0.7;`)
      .replace('#include <opaque_fragment>', `
        float rim = pow(1.0 - saturate(dot(normalize(vViewPosition), normal)), 3.2);
        outgoingLight += vec3(0.42, 0.6, 1.0) * rim * 0.42;
        #include <opaque_fragment>`);
  };

  const scene = new Scene();
  const figure = new Group();
  const body = new Mesh(geometry, material);
  body.position.y = -0.915;
  figure.add(body);
  scene.add(figure);

  // A quiet pool of light so the feet meet a floor.
  const floor = new Mesh(
    new CircleGeometry(0.42, 48),
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      vertexShader: 'varying vec2 p; void main(){ p = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec2 p; void main(){ float r = length(p); gl_FragColor = vec4(0.36, 0.5, 0.78, 0.34 * pow(max(0.0, 1.0 - r), 1.6)); }',
    })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.915;
  scene.add(floor);

  const key = new DirectionalLight('#FFFFFF', 2.5);
  key.position.set(-1.6, 2.2, 2.4);
  const fill = new DirectionalLight('#8FB4FF', 0.75);
  fill.position.set(2.4, 0.4, 1.6);
  const edgeLight = new DirectionalLight('#7FA8FF', 1.6);
  edgeLight.position.set(1.4, 1.6, -2.4);
  scene.add(key, fill, edgeLight, new HemisphereLight('#C9D8F2', '#10141B', 0.9));

  const FOV = 20;
  const camera = new PerspectiveCamera(FOV, 1, 1, 20);

  let yaw = opts.pose.yaw ?? (opts.reducedMotion ? REST_YAW : REST_YAW - 0.9);
  let target: number | null = opts.pose.yaw ?? REST_YAW;
  let spin = 0;
  let side: 'front' | 'back' = Math.cos(yaw) >= 0 ? 'front' : 'back';
  let selected = opts.selected;
  const pickTo = uniforms.uPick.value.slice();
  const tintTo = uniforms.uTint.value.map((c) => c.clone());

  const view: View = {
    scene,
    camera,
    resize(w, h) {
      // Fit the whole figure, by width on narrow hosts, with a little air.
      const tan = Math.tan((FOV * Math.PI) / 360);
      const d = Math.max(1.89 / (2 * tan), 1.02 / (2 * tan * (w / h)));
      camera.position.set(0, 0.32, d);
      camera.lookAt(0, -0.012, 0);
    },
    tick(dt) {
      let more = false;
      if (target !== null) {
        yaw = opts.reducedMotion ? target : ease(yaw, target, dt, 5.5);
        if (yaw === target) target = null;
        else more = true;
      } else if (Math.abs(spin) > 0.02 && !dragging) {
        yaw += spin * dt;
        spin *= Math.exp(-4 * dt);
        more = true;
      }
      figure.rotation.y = yaw;
      opts.pose.yaw = target ?? yaw;
      const now = Math.cos(yaw) >= 0 ? 'front' : 'back';
      if (now !== side) {
        side = now;
        opts.onTurn(side);
      }
      const rate = opts.reducedMotion ? 1e4 : 9;
      const p = uniforms.uPick.value;
      for (let i = 0; i < 11; i++) {
        p[i] = ease(p[i], pickTo[i], dt, rate);
        const c = uniforms.uTint.value[i];
        c.setRGB(ease(c.r, tintTo[i].r, dt, rate), ease(c.g, tintTo[i].g, dt, rate), ease(c.b, tintTo[i].b, dt, rate));
        if (p[i] !== pickTo[i] || !c.equals(tintTo[i])) more = true;
      }
      const any = selected ? 1 : 0;
      uniforms.uAny.value = ease(uniforms.uAny.value, any, dt, rate);
      return more || uniforms.uAny.value !== any;
    },
  };
  let dragging = false;
  const applyLevels = (levels: Record<Muscle, number>) => REGIONS.forEach((m, i) => tintTo[i + 1].set(levelColor(levels[m])));
  const applySelection = () => REGIONS.forEach((m, i) => (pickTo[i + 1] = m === selected ? 1 : 0));
  applyLevels(opts.levels);
  applySelection();
  tintTo.forEach((c, i) => uniforms.uTint.value[i].copy(c));

  const stage = openStage(host, view, opts);
  const { canvas, invalidate } = stage;

  /** Turns the short way round. */
  const turnTo = (angle: number) => {
    const turn = Math.PI * 2;
    target = angle + Math.round((yaw - angle) / turn) * turn;
    spin = 0;
    invalidate();
  };

  function regionAt(e: PointerEvent): Muscle | null {
    const r = canvas.getBoundingClientRect();
    const ray = new Raycaster();
    ray.setFromCamera(new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), camera);
    const hit = ray.intersectObject(body)[0];
    if (!hit?.face) return null;
    // Between panels, take the nearest one within about 2 cm so small muscles are easy to hit.
    const near = [hit.face.a, hit.face.b, hit.face.c].sort((a, b) => edges[a] - edges[b])[0];
    return edges[near] < 100 && regions[near] ? REGIONS[regions[near] - 1] : null;
  }

  // Sideways drags turn the figure; vertical ones are left to the browser to scroll the page.
  canvas.style.touchAction = 'pan-y';
  canvas.style.cursor = 'grab';
  let start: { x: number; y: number; yaw: number; id: number } | null = null;
  let lastMove = { x: 0, t: 0 };
  canvas.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary || e.button) return;
    start = { x: e.clientX, y: e.clientY, yaw, id: e.pointerId };
    lastMove = { x: e.clientX, t: e.timeStamp };
    spin = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!start || e.pointerId !== start.id) return;
    const dx = e.clientX - start.x;
    if (!dragging) {
      if (Math.abs(dx) < 6) return;
      dragging = true;
      target = null;
      start = { ...start, x: e.clientX, yaw };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      return;
    }
    yaw = start.yaw + dx * 0.011;
    const dt = Math.max(1, e.timeStamp - lastMove.t) / 1000;
    spin = spin * 0.6 + (((e.clientX - lastMove.x) * 0.011) / dt) * 0.4;
    lastMove = { x: e.clientX, t: e.timeStamp };
    invalidate();
  });
  const end = (e: PointerEvent) => {
    if (!start || e.pointerId !== start.id) return;
    const tapped = !dragging && e.type === 'pointerup' && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 8;
    if (e.timeStamp - lastMove.t > 80 || opts.reducedMotion || !dragging) spin = 0;
    dragging = false;
    start = null;
    canvas.style.cursor = 'grab';
    if (tapped) opts.onPick(regionAt(e));
    invalidate();
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  return {
    close: stage.close,
    setLevels(levels) {
      applyLevels(levels);
      invalidate();
    },
    select(m, turn) {
      selected = m;
      applySelection();
      if (m && turn) turnTo(FACING[m]);
      invalidate();
    },
    face: (to) => turnTo(to === 'front' ? REST_YAW : Math.PI + REST_YAW),
  };
}

// ---- Readiness dial ------------------------------------------------------------------------

export type DialHandle = Handle & { setValue: (v: number) => void };

const R = 1;
const TUBE = 0.105;

export function openDial(host: HTMLElement, opts: Options & { value: number; pose: { value?: number } }): DialHandle {
  const scene = new Scene();
  const dial = new Group();
  scene.add(dial);

  // Track: a machined ring with a rounded channel the progress tube sits in.
  const profile: Vector2[] = [];
  const outer = 0.165;
  const depth = 0.15;
  const corner = 0.05;
  const arc = (cx: number, cy: number, r: number, a0: number, a1: number, n: number) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + ((a1 - a0) * i) / n;
      profile.push(new Vector2(cx + r * Math.cos(a), cy + r * Math.sin(a)));
    }
  };
  const q = Math.PI / 2;
  arc(R - outer + corner, -depth / 2 + corner, corner, -q, -2 * q, 6);
  arc(R - outer + corner / 2, depth / 2 - corner / 2, corner / 2, 2 * q, q, 5);
  arc(R, depth / 2, TUBE + 0.012, 2 * q, 4 * q, 18);
  arc(R + outer - corner / 2, depth / 2 - corner / 2, corner / 2, q, 0, 5);
  arc(R + outer - corner, -depth / 2 + corner, corner, 0, -q, 6);
  const track = new Mesh(new LatheGeometry(profile.reverse(), 160), new MeshStandardMaterial({ color: '#39424F', roughness: 0.42, metalness: 0.35, side: 2 }));
  track.rotation.x = q;
  dial.add(track);

  // Progress: a full tube that the shader cuts at the current angle, with a round cap at each end.
  const sweep = { value: 0 };
  const deep = new Color(colors.accentFill);
  const bright = new Color('#7FB0FF');
  const glow = new MeshStandardMaterial({ color: deep, roughness: 0.3, metalness: 0, emissive: deep, emissiveIntensity: 0.45 });
  glow.onBeforeCompile = (s) => {
    s.uniforms.uSweep = sweep;
    s.uniforms.uBright = { value: bright };
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vRing;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRing = position.xy;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vRing; uniform float uSweep; uniform vec3 uBright;')
      .replace('#include <color_fragment>', `
        float turn = atan(vRing.x, vRing.y);
        if (turn < 0.0) turn += 6.2831853;
        if (turn > uSweep) discard;
        float along = turn / 6.2831853;
        diffuseColor.rgb = mix(diffuseColor.rgb, uBright, along);`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = mix(totalEmissiveRadiance, uBright * 0.45, along);');
  };
  const bar = new Group();
  bar.position.z = depth / 2;
  const tube = new Mesh(new TorusGeometry(R, TUBE, 20, 200), glow);
  const capGeometry = new SphereGeometry(TUBE, 24, 16);
  const tail = new Mesh(capGeometry, new MeshStandardMaterial({ color: deep, roughness: 0.3, emissive: deep, emissiveIntensity: 0.45 }));
  tail.position.set(0, R, 0);
  const headMaterial = new MeshStandardMaterial({ roughness: 0.3, emissiveIntensity: 0.45 });
  const head = new Mesh(capGeometry, headMaterial);
  const lamp = new PointLight('#6AA1FF', 0.9, 1.4, 1.6);
  bar.add(tube, tail, head, lamp);
  dial.add(bar);

  const key = new DirectionalLight('#FFFFFF', 2.6);
  key.position.set(-1.5, 2.4, 2.6);
  const rim = new DirectionalLight('#7FA8FF', 1.4);
  rim.position.set(2.2, -1.2, 1);
  scene.add(key, rim, new HemisphereLight('#C9D8F2', '#0B0E13', 0.8));

  const camera = new PerspectiveCamera(24, 1, 1, 20);
  camera.position.set(0, 0, 5.75);

  let target = opts.value;
  let value = opts.pose.value ?? (opts.reducedMotion ? target : 0);
  let settle = opts.pose.value !== undefined || opts.reducedMotion ? 1 : 0;
  function pose() {
    dial.rotation.set(-0.36 - (1 - settle) * 0.4, 0.22 + (1 - settle) * 0.55, 0);
    const a = value * Math.PI * 2;
    sweep.value = a;
    head.position.set(Math.sin(a) * R, Math.cos(a) * R, 0);
    headMaterial.color.copy(deep).lerp(bright, value);
    headMaterial.emissive.copy(headMaterial.color);
    lamp.position.set(head.position.x, head.position.y, 0.22);
    bar.visible = value > 0;
  }
  pose();

  const stage = openStage(
    host,
    {
      scene,
      camera,
      tick(dt) {
        value = opts.reducedMotion ? target : ease(value, target, dt, 4.5);
        settle = ease(settle, 1, dt, 4);
        pose();
        opts.pose.value = target;
        return value !== target || settle !== 1;
      },
    },
    opts
  );
  stage.canvas.style.pointerEvents = 'none';
  return {
    close: stage.close,
    setValue(v) {
      target = v;
      stage.invalidate();
    },
  };
}
