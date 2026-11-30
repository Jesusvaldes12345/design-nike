// The landing page's 3D stage: the AF1 as separate part splats (one gsplat entity each) that can be
// pulled apart. PlayCanvas 2.22 sorts every gsplat component together ("unified"), so parts that
// overlap while assembled still composite correctly.
//
//   const stage = await createExplodeStage(canvas, { manifestUrl, onProgress });
//   stage.setTarget({ offsets: { laces: [0, .3, 0], … }, camera: { yaw, pitch, fit, target, shiftX, shiftY } });
//   stage.project('laces')  → { x, y, visible } in CSS px, for labels
//
// Spaces: part files are in FILE space (x - 0.5, -y, -z of the model). The stage rotates them 180° about
// Z (handheld's default orientation), so on screen the toe points left and up is up. Offsets and camera
// targets come in as MODEL deltas [toe, up, lateral] and are converted here.
import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.22.0/build/playcanvas.mjs';
import { fetchSplat, hasWebGL2 } from './splat-viewer.js';

const FOV = 32;
const DAMP = 7;          // 1/s: how fast the shoe catches up with the scroll (higher = tighter)

const modelToFile = ([t, u, l]) => [t, -u, -l];
const modelToDisplay = ([t, u, l]) => [-t, u, -l];

export { hasWebGL2 };

export async function createExplodeStage(canvas, { manifestUrl, onProgress, reducedMotion = false } = {}) {
  const base = new URL(manifestUrl, location.href);
  const manifest = await (await fetch(base, { cache: 'no-cache' })).json();
  const ids = Object.keys(manifest.parts);

  const app = new pc.Application(canvas, {
    mouse: null, touch: null,
    graphicsDeviceOptions: { alpha: true, antialias: false, premultipliedAlpha: true },
  });
  app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_AUTO);
  const size = () => {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    app.resizeCanvas(w, h);
    app.renderNextFrame = true;
  };
  new ResizeObserver(size).observe(canvas);
  size();

  const camera = new pc.Entity('camera');
  camera.addComponent('camera', { fov: FOV, clearColor: new pc.Color(0, 0, 0, 0), nearClip: 0.01, farClip: 50 });
  app.root.addChild(camera);

  // orient (file → display) > centre (shoe centred on the origin) > one entity per part
  const orient = new pc.Entity('orient');
  orient.setLocalEulerAngles(0, 0, 180);
  const centre = new pc.Entity('centre');
  app.root.addChild(orient); orient.addChild(centre);
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const id of ids) for (let k = 0; k < 3; k++) {
    min[k] = Math.min(min[k], manifest.parts[id].min[k]); max[k] = Math.max(max[k], manifest.parts[id].max[k]);
  }
  centre.setLocalPosition(...[0, 1, 2].map((k) => -(min[k] + max[k]) / 2));
  const fileCentre = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);

  /* ---------- load every part, in parallel, with one combined progress */
  const loaded = new Map();
  const frac = Object.fromEntries(ids.map((id) => [id, 0]));
  const total = ids.reduce((s, id) => s + manifest.parts[id].count, 0);
  const report = () => onProgress?.(ids.reduce((s, id) => s + frac[id] * manifest.parts[id].count, 0) / total);
  await Promise.all(ids.map(async (id) => {
    const url = new URL(manifest.parts[id].file, base).href;
    const buf = await fetchSplat(url, (f) => { frac[id] = f; report(); });
    await new Promise((resolve, reject) => {
      const asset = new pc.Asset(id, 'gsplat', { url, filename: manifest.parts[id].file, contents: new Response(buf) });
      asset.on('error', reject);
      asset.ready(() => {
        const e = new pc.Entity(id);
        e.addComponent('gsplat', { asset });
        e.enabled = false;               // shown all at once, when the whole shoe is in
        centre.addChild(e);
        loaded.set(id, e);
        resolve();
      });
      app.assets.add(asset);
      app.assets.load(asset);
    });
  }));
  for (const e of loaded.values()) e.enabled = true;

  /* ---------- state: `cur` chases `goal` every frame */
  const zero = () => Object.fromEntries(ids.map((id) => [id, [0, 0, 0]]));
  const goal = { offsets: zero(), cam: { yaw: 0, pitch: 8, fit: 0.56, target: [0, 0, 0], shiftX: 0, shiftY: 0 } };
  const cur = structuredClone(goal);
  const pointer = { x: 0, y: 0, cx: 0, cy: 0 };
  let running = true, snap = true;

  function setTarget({ offsets, camera: cam } = {}) {
    if (offsets) for (const id of ids) goal.offsets[id] = offsets[id] || [0, 0, 0];
    if (cam) Object.assign(goal.cam, cam);
    app.renderNextFrame = true;
  }
  if (!reducedMotion) {
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1;
      app.renderNextFrame = true;
    }, { passive: true });
  }

  const v = new pc.Vec3(), right = new pc.Vec3(), up = new pc.Vec3();
  function place(dt) {
    const k = snap || reducedMotion ? 1 : 1 - Math.exp(-dt * DAMP);
    snap = false;
    let moving = false;
    const step = (a, b) => { const d = (b - a) * k; if (Math.abs(b - a) > 1e-5) moving = true; return a + d; };
    for (const id of ids) {
      const c = cur.offsets[id], g = goal.offsets[id];
      for (let i = 0; i < 3; i++) c[i] = step(c[i], g[i]);
      loaded.get(id)?.setLocalPosition(...modelToFile(c));
    }
    for (const key of ['yaw', 'pitch', 'fit', 'shiftX', 'shiftY']) cur.cam[key] = step(cur.cam[key], goal.cam[key]);
    for (let i = 0; i < 3; i++) cur.cam.target[i] = step(cur.cam.target[i], goal.cam.target[i]);
    // pointer parallax: a few degrees of orbit, eased separately so it feels like weight, not lag
    const pk = 1 - Math.exp(-dt * 3);
    pointer.cx += (pointer.x - pointer.cx) * pk; pointer.cy += (pointer.y - pointer.cy) * pk;
    if (Math.abs(pointer.x - pointer.cx) + Math.abs(pointer.y - pointer.cy) > 1e-4) moving = true;

    const { yaw, pitch, fit, target, shiftX, shiftY } = cur.cam;
    const ya = (yaw + pointer.cx * 5) * Math.PI / 180, pa = (pitch - pointer.cy * 3) * Math.PI / 180;
    const aspect = (canvas.clientWidth || innerWidth) / (canvas.clientHeight || innerHeight);
    const half = FOV / 2 * Math.PI / 180;
    const dist = fit / Math.min(Math.tan(half), Math.tan(half) * aspect);
    const t = modelToDisplay(target);
    const dir = [Math.cos(pa) * Math.sin(ya), Math.sin(pa), -Math.cos(pa) * Math.cos(ya)];
    camera.setPosition(t[0] + dir[0] * dist, t[1] + dir[1] * dist, t[2] + dir[2] * dist);
    camera.lookAt(t[0], t[1], t[2]);
    // lens shift: slide camera and target sideways so the shoe sits at (shiftX, shiftY) in NDC
    right.copy(camera.right); up.copy(camera.up);
    const hw = dist * Math.tan(half) * aspect, hh = dist * Math.tan(half);
    v.copy(camera.getPosition()).add(right.mulScalar(-shiftX * hw)).add(up.mulScalar(-shiftY * hh));
    camera.setPosition(v);
    return moving;
  }

  // unified splats sort on a worker and draw a few frames later, so keep rendering while on screen
  // (pause() stops it when the take-apart scrolls away)
  app.on('update', (dt) => { if (running) place(Math.min(dt, 0.1)); });
  app.start();
  app.renderNextFrame = true;

  /* ---------- screen position of a part (its centroid, where it currently is) */
  const wp = new pc.Vec3(), sp = new pc.Vec3();
  function project(id) {
    const part = manifest.parts[id], e = loaded.get(id);
    if (!part || !e) return null;
    const off = modelToFile(cur.offsets[id]);
    // centroid in file space, plus the part's offset, minus the centre, then through orient
    const f = part.centroid.map((c, i) => c + off[i] - fileCentre[i]);
    wp.set(f[0], f[1], f[2]);
    orient.getWorldTransform().transformPoint(wp, wp);
    camera.camera.worldToScreen(wp, sp);             // CSS px (the device's client rect)
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const ahead = v.copy(wp).sub(camera.getPosition()).dot(camera.forward) > 0;
    return { x: sp.x, y: sp.y, visible: ahead && sp.x > 0 && sp.x < w && sp.y > 0 && sp.y < h };
  }

  return {
    ids, manifest, app, setTarget, project,
    onFrame(fn) { app.on('framerender', fn); },
    pause() { running = false; app.autoRender = false; },
    resume() { running = true; app.autoRender = true; },
    jump() { snap = true; app.renderNextFrame = true; },
  };
}
