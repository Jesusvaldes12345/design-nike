// The landing page's 3D stage: the all-black AF1 GLB (public/models/af1_black.glb), rendered with
// three.js. Its 22 meshes are grouped by their `group` extra (laces, tongue, heel, …), and each group
// can be pulled away from the upper.
//
//   const stage = await createExplodeStage(canvas, { url, onProgress });
//   stage.setTarget({ offsets: { laces: [0, .3, 0], … }, camera: { yaw, pitch, fit, target, shiftX, shiftY } });
//   stage.project('laces')  → { x, y, visible } in CSS px, for labels
//
// Spaces: offsets and camera targets come in as MODEL deltas [toe, up, lateral], with the shoe scaled to
// length 1 and centred on the origin. The GLB has the toe at −X and the lateral side at +Z, so
// MODEL → GLB is [−toe, up, lateral]. A camera at +Z (yaw 0) sees the Swoosh side, toe on the left.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

const FOV = 32;
const DAMP = 7;          // 1/s: how fast the shoe catches up with the scroll (higher = tighter)
const DRACO = 'https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/libs/draco/gltf/';

const modelToGlb = ([t, u, l]) => [-t, u, l];

export const hasWebGL2 = () => {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
};

export async function createExplodeStage(canvas, { url, onProgress, reducedMotion = false } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  // black leather only reads if it has something to reflect: a soft studio room, a key and a rim light
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  const key = new THREE.DirectionalLight(0xffffff, 2.0); key.position.set(-3, 6, 6); scene.add(key);
  const rim = new THREE.DirectionalLight(0xffffff, 3.0); rim.position.set(4, 3, -6); scene.add(rim);

  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.01, 50);

  /* ---------- load */
  const draco = new DRACOLoader().setDecoderPath(DRACO);
  const loader = new GLTFLoader().setDRACOLoader(draco);
  const gltf = await new Promise((resolve, reject) => loader.load(url, resolve,
    (e) => { if (e.total) onProgress?.(e.loaded / e.total); }, reject));
  draco.dispose();
  onProgress?.(1);

  // normalise: shoe length 1, centred on the origin, so the camera numbers in landing.config.js stay small
  const shoe = gltf.scene;
  const box = new THREE.Box3().setFromObject(shoe);
  const size = box.getSize(new THREE.Vector3()), centre = box.getCenter(new THREE.Vector3());
  const unit = 1 / Math.max(size.x, size.y, size.z);
  const root = new THREE.Group();
  root.scale.setScalar(unit);
  shoe.position.sub(centre);
  root.add(shoe);
  scene.add(root);

  // one entry per group: its nodes, their rest positions, and the group's centre (for labels)
  const groups = new Map();
  shoe.traverse((o) => {
    const g = o.userData?.group;
    if (!g || o === shoe) return;
    if (!groups.has(g)) groups.set(g, { nodes: [], box: new THREE.Box3() });
    const entry = groups.get(g);
    entry.nodes.push({ o, rest: o.position.clone() });
  });
  shoe.updateMatrixWorld(true);
  for (const entry of groups.values()) {
    for (const { o } of entry.nodes) entry.box.expandByObject(o);
    entry.centre = root.worldToLocal(entry.box.getCenter(new THREE.Vector3()));   // root-local (model) space
  }
  const ids = [...groups.keys()];

  /* ---------- state: `cur` chases `goal` every frame */
  const zero = () => Object.fromEntries(ids.map((id) => [id, [0, 0, 0]]));
  const goal = { offsets: zero(), cam: { yaw: 0, pitch: 8, fit: 0.56, target: [0, 0, 0], shiftX: 0, shiftY: 0 } };
  const cur = structuredClone(goal);
  const pointer = { x: 0, y: 0, cx: 0, cy: 0 };
  let running = true, snap = true, dirty = true;

  function setTarget({ offsets, camera: cam } = {}) {
    if (offsets) for (const id of ids) goal.offsets[id] = offsets[id] || [0, 0, 0];
    if (cam) Object.assign(goal.cam, cam);
    dirty = true;
  }
  if (!reducedMotion) {
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      pointer.x = e.clientX / innerWidth * 2 - 1; pointer.y = e.clientY / innerHeight * 2 - 1;
      dirty = true;
    }, { passive: true });
  }

  const resize = () => {
    const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  const v = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  function place(dt) {
    const k = snap || reducedMotion ? 1 : 1 - Math.exp(-dt * DAMP);
    snap = false;
    let moving = false;
    const step = (a, b) => { if (Math.abs(b - a) > 1e-5) moving = true; return a + (b - a) * k; };
    for (const id of ids) {
      const c = cur.offsets[id], g = goal.offsets[id];
      for (let i = 0; i < 3; i++) c[i] = step(c[i], g[i]);
      const d = modelToGlb(c).map((x) => x / unit);                // model units → GLB units
      for (const { o, rest } of groups.get(id).nodes) o.position.set(rest.x + d[0], rest.y + d[1], rest.z + d[2]);
    }
    for (const key of ['yaw', 'pitch', 'fit', 'shiftX', 'shiftY']) cur.cam[key] = step(cur.cam[key], goal.cam[key]);
    for (let i = 0; i < 3; i++) cur.cam.target[i] = step(cur.cam.target[i], goal.cam.target[i]);
    // pointer parallax: a few degrees of orbit, eased separately so it feels like weight, not lag
    const pk = 1 - Math.exp(-dt * 3);
    pointer.cx += (pointer.x - pointer.cx) * pk; pointer.cy += (pointer.y - pointer.cy) * pk;
    if (Math.abs(pointer.x - pointer.cx) + Math.abs(pointer.y - pointer.cy) > 1e-4) moving = true;

    const { yaw, pitch, fit, target, shiftX, shiftY } = cur.cam;
    const ya = (yaw + pointer.cx * 5) * Math.PI / 180, pa = (pitch - pointer.cy * 3) * Math.PI / 180;
    const half = FOV / 2 * Math.PI / 180;
    const dist = fit / Math.min(Math.tan(half), Math.tan(half) * camera.aspect);
    const t = modelToGlb(target);
    const dir = [Math.cos(pa) * Math.sin(ya), Math.sin(pa), Math.cos(pa) * Math.cos(ya)];
    camera.position.set(t[0] + dir[0] * dist, t[1] + dir[1] * dist, t[2] + dir[2] * dist);
    camera.lookAt(t[0], t[1], t[2]);
    // lens shift: slide the camera sideways so the shoe sits at (shiftX, shiftY) in NDC
    camera.updateMatrixWorld();
    right.setFromMatrixColumn(camera.matrixWorld, 0); up.setFromMatrixColumn(camera.matrixWorld, 1);
    const hw = dist * Math.tan(half) * camera.aspect, hh = dist * Math.tan(half);
    camera.position.addScaledVector(right, -shiftX * hw).addScaledVector(up, -shiftY * hh);
    camera.updateMatrixWorld();
    return moving;
  }

  const frameFns = [];
  let last = performance.now(), raf = 0;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1); last = now;
    if (!running) return;
    const moving = place(dt);
    if (moving || dirty) {
      renderer.render(scene, camera);
      dirty = false;
      for (const fn of frameFns) fn();
    }
  }
  raf = requestAnimationFrame(loop);

  /* ---------- screen position of a group's centre, where it currently is */
  const p = new THREE.Vector3();
  function project(id) {
    const entry = groups.get(id);
    if (!entry) return null;
    const off = cur.offsets[id];
    p.copy(entry.centre).add(v.set(-off[0], off[1], off[2]).divideScalar(unit));   // still root-local
    root.localToWorld(p);
    const ahead = v.copy(p).sub(camera.position).dot(camera.getWorldDirection(up)) > 0;
    p.project(camera);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const x = (p.x * 0.5 + 0.5) * w, y = (-p.y * 0.5 + 0.5) * h;
    return { x, y, visible: ahead && x > 0 && x < w && y > 0 && y < h };
  }

  return {
    ids, renderer, setTarget, project,
    onFrame(fn) { frameFns.push(fn); },
    pause() { running = false; },
    resume() { running = true; dirty = true; last = performance.now(); },
    jump() { snap = true; dirty = true; },
    destroy() { cancelAnimationFrame(raf); renderer.dispose(); },
  };
}
