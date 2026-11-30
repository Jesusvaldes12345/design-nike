// SplatViewer: the PlayCanvas Gaussian-splat viewer from handheld.html, as a reusable module.
// Scene graph: pivot > orient > offset > splat. The pivot rotates, the camera only dollies (and pans
// when a hotspot preset asks it to). Defaults reproduce handheld.html exactly.
import * as pc from 'https://cdn.jsdelivr.net/npm/playcanvas@2.22.0/build/playcanvas.mjs';

export { pc };

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

// orientation presets: most 3DGS captures come in y-down, so a 180° flip is first
export const ORIENT_PRESETS = [[0, 0, 180], [0, 0, 0], [-90, 0, 0], [90, 0, 0], [180, 0, 0], [0, 180, 180]];

export const DEFAULTS = {
  fov: 42,
  dprCap: 2,
  fillWindow: true,        // handheld: canvas fills the window; false = canvas follows its CSS box
  pitchMin: -85,
  pitchMax: 85,
  zoomMin: 0.05,           // × home distance
  zoomMax: 8,
  autoSpin: true,
  idleDelay: 2000,         // ms before auto-spin starts
  spinSpeed: 9,            // deg / s
  damping: 0.90,           // inertia per 60 Hz frame
  orientPreset: 0,
  frameFill: 0.82,         // how much of the view the subject's radius fills
};

export function hasWebGL2() {
  try { return !!document.createElement('canvas').getContext('webgl2'); } catch { return false; }
}

/* ---------------------------------------------------------------- framing helpers */
export function percentileBounds(centers, lo = 0.02, hi = 0.98) {
  const n = Math.floor(centers.length / 3);
  const stride = Math.max(1, Math.floor(n / 200000));     // sample big scenes
  const m = Math.ceil(n / stride);
  const xs = new Float32Array(m), ys = new Float32Array(m), zs = new Float32Array(m);
  let k = 0;
  for (let i = 0; i < n; i += stride) {
    const x = centers[i * 3], y = centers[i * 3 + 1], z = centers[i * 3 + 2];
    if (!Number.isFinite(x + y + z)) continue;
    xs[k] = x; ys[k] = y; zs[k] = z; k++;
  }
  const pick = (arr) => {
    const s = arr.subarray(0, k).sort();
    return [s[Math.floor((k - 1) * lo)], s[Math.floor((k - 1) * hi)]];
  };
  const [x0, x1] = pick(xs), [y0, y1] = pick(ys), [z0, z1] = pick(zs);
  return { min: [x0, y0, z0], max: [x1, y1, z1] };
}

// meta.json fallback for .sog bundles with no centres on the resource
export async function sogMetaBounds(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf);
  let eocd = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return null;
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  for (let e = 0; e < count; e++) {
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    if (name !== 'meta.json') continue;
    const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
    let bytes = u8.slice(start, start + csize);
    if (method === 8) {
      const out = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      bytes = new Uint8Array(await new Response(out).arrayBuffer());
    }
    const meta = JSON.parse(new TextDecoder().decode(bytes));
    const dec = (v) => Math.sign(v) * (Math.exp(Math.abs(v)) - 1);
    const mins = meta?.means?.mins, maxs = meta?.means?.maxs;
    if (!mins || !maxs) return null;
    return { min: mins.map(dec), max: maxs.map(dec) };
  }
  return null;
}

/* ---------------------------------------------------------------- fetch with progress (for prefetching) */
const fetchCache = new Map();
export function fetchSplat(url, onProgress) {
  let entry = fetchCache.get(url);
  if (!entry) {
    entry = { listeners: new Set(), loaded: 0, total: 0 };
    entry.promise = (async () => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${url}: ${res.status}`);
      entry.total = +res.headers.get('content-length') || 0;
      if (!res.body?.getReader) { const b = await res.arrayBuffer(); entry.loaded = b.byteLength; entry.listeners.forEach((f) => f(1)); return b; }
      const reader = res.body.getReader(), chunks = [];
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value); entry.loaded += value.byteLength;
        const f = entry.total ? entry.loaded / entry.total : 0;
        entry.listeners.forEach((fn) => fn(f));
      }
      return new Blob(chunks).arrayBuffer();
    })();
    entry.promise.catch(() => fetchCache.delete(url));
    fetchCache.set(url, entry);
  }
  if (onProgress) {
    entry.listeners.add(onProgress);
    onProgress(entry.total ? entry.loaded / entry.total : 0);
    entry.promise.finally(() => entry.listeners.delete(onProgress));
  }
  return entry.promise;
}

/* ---------------------------------------------------------------- viewer */
export function createSplatViewer(canvas, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const listeners = {};
  const emit = (name, ...args) => (listeners[name] || []).forEach((fn) => fn(...args));

  const app = new pc.Application(canvas, {
    mouse: null, touch: null,
    graphicsDeviceOptions: { alpha: true, antialias: false, premultipliedAlpha: true }
  });
  app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, opt.dprCap);
  if (opt.fillWindow) {
    app.setCanvasFillMode(pc.FILLMODE_FILL_WINDOW);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    window.addEventListener('resize', () => app.resizeCanvas());
  } else {
    app.setCanvasFillMode(pc.FILLMODE_NONE);
    app.setCanvasResolution(pc.RESOLUTION_AUTO);
    const ro = new ResizeObserver(() => {
      app.graphicsDevice.maxPixelRatio = Math.min(window.devicePixelRatio || 1, opt.dprCap);
      app.resizeCanvas(canvas.clientWidth, canvas.clientHeight);
    });
    ro.observe(canvas);
  }

  const camera = new pc.Entity('camera');
  camera.addComponent('camera', { fov: opt.fov, clearColor: new pc.Color(0, 0, 0, 0), nearClip: 0.01, farClip: 1000 });
  app.root.addChild(camera);

  const pivot = new pc.Entity('pivot');
  const orient = new pc.Entity('orient');
  const offset = new pc.Entity('offset');
  app.root.addChild(pivot); pivot.addChild(orient); orient.addChild(offset);
  let splat = null, currentAsset = null, centers = null;

  let presetIndex = opt.orientPreset;
  const applyPreset = () => orient.setLocalEulerAngles(...ORIENT_PRESETS[presetIndex]);
  applyPreset();

  /* ---------- view state */
  const view = { yaw: 0, pitch: 0, roll: 0, dist: 3, homeDist: 3, vYaw: 0, vPitch: 0, panX: 0, panY: 0 };
  const state = { autoSpin: opt.autoSpin, lastInteract: -1e9, orbiting: false, loaded: false, running: true };
  const qY = new pc.Quat(), qP = new pc.Quat(), qR = new pc.Quat(), qT = new pc.Quat();
  let flight = null;

  const clampPitch = (p) => clamp(p, opt.pitchMin, opt.pitchMax);
  const clampDist = (d) => clamp(d, view.homeDist * opt.zoomMin, view.homeDist * opt.zoomMax);

  function resetView() {
    flight = null;
    view.yaw = 0; view.pitch = 0; view.roll = 0; view.vYaw = 0; view.vPitch = 0;
    view.panX = 0; view.panY = 0;
    view.dist = view.homeDist;
    emit('reset');
  }
  const touched = () => { state.lastInteract = performance.now(); };

  function rotationFor(yaw, pitch, roll, out) {
    qY.setFromEulerAngles(0, yaw, 0);
    qP.setFromEulerAngles(pitch, 0, 0);
    qR.setFromEulerAngles(0, 0, roll);
    return out.mul2(qR, qP).mul(qY);        // roll about view axis, then pitch, then yaw
  }

  function applyView() {
    pivot.setLocalRotation(rotationFor(view.yaw, view.pitch, view.roll, qT));
    camera.setLocalPosition(view.panX, view.panY, view.dist);
    camera.lookAt(view.panX, view.panY, 0);
  }

  app.on('update', (dt) => {
    const now = performance.now();
    const step = Math.min(dt * 60, 3);       // frame-normalised so damping holds at any refresh rate
    if (flight) {
      const t = clamp((now - flight.t0) / flight.dur, 0, 1), e = easeInOut(t);
      for (const k of ['yaw', 'pitch', 'roll', 'dist', 'panX', 'panY']) view[k] = flight.from[k] + (flight.to[k] - flight.from[k]) * e;
      if (t >= 1) { const done = flight.done; flight = null; done?.(); }
      touched();
    } else if (!state.orbiting) {
      view.yaw += view.vYaw * step;
      view.pitch = clampPitch(view.pitch + view.vPitch * step);
      const damp = Math.pow(opt.damping, step);
      view.vYaw *= damp; view.vPitch *= damp;
      if (Math.abs(view.vYaw) < 1e-3) view.vYaw = 0;
      if (Math.abs(view.vPitch) < 1e-3) view.vPitch = 0;
    }
    if (state.autoSpin && !flight && now - state.lastInteract > opt.idleDelay && !view.vYaw && !view.vPitch) view.yaw += opt.spinSpeed * dt;
    applyView();
    emit('frame', dt);
  });
  app.start();

  /* ---------- framing */
  function frame(bounds) {
    const c = [0, 1, 2].map((i) => (bounds.min[i] + bounds.max[i]) / 2);
    const ext = [0, 1, 2].map((i) => bounds.max[i] - bounds.min[i]);
    const radius = Math.max(0.05, 0.5 * Math.hypot(...ext));
    offset.setLocalPosition(-c[0], -c[1], -c[2]);
    // a canvas loaded in a hidden tab/pane has no size yet: fall back to the window's shape
    const cw = canvas.clientWidth || window.innerWidth || 1, ch = canvas.clientHeight || window.innerHeight || 1;
    const aspect = cw / ch;
    const half = (opt.fov / 2) * Math.PI / 180;
    const fit = Math.min(Math.tan(half), Math.tan(half) * aspect);
    view.homeDist = (radius * opt.frameFill) / fit;
    camera.camera.nearClip = Math.max(0.001, view.homeDist * 0.002);
    camera.camera.farClip = view.homeDist * 60;
    resetView();
  }

  /* ---------- loading */
  function load(buf, filename) {
    return new Promise((resolve, reject) => {
      const ext = filename.toLowerCase().split('.').pop();
      if (ext !== 'sog' && ext !== 'ply') { reject(new Error('unsupported file: ' + filename)); return; }
      // PlayCanvas' PLY reader streams from a Response body; the SOG reader takes the ArrayBuffer as-is.
      const contents = ext === 'ply' ? new Response(buf) : buf;
      const asset = new pc.Asset(filename, 'gsplat', { url: filename, filename, contents });
      asset.on('error', (err) => { console.error(err); reject(err); });
      asset.ready(async () => {
        if (splat) { splat.destroy(); splat = null; }
        if (currentAsset) { app.assets.remove(currentAsset); currentAsset.unload(); }
        currentAsset = asset;
        splat = new pc.Entity('splat');
        splat.addComponent('gsplat', { asset });
        offset.addChild(splat);
        let bounds = null;
        centers = asset.resource?.centers || null;
        if (centers && centers.length >= 3) bounds = percentileBounds(centers);
        if (!bounds && ext === 'sog') bounds = await sogMetaBounds(buf).catch(() => null);
        if (!bounds && asset.resource?.aabb) {
          const a = asset.resource.aabb, c = a.center, h = a.halfExtents;
          bounds = { min: [c.x - h.x, c.y - h.y, c.z - h.z], max: [c.x + h.x, c.y + h.y, c.z + h.z] };
        }
        frame(bounds || { min: [-1, -1, -1], max: [1, 1, 1] });
        state.lastInteract = performance.now() - 1500;
        state.loaded = true;
        emit('load');
        resolve();
      });
      app.assets.add(asset);
      app.assets.load(asset);
    });
  }

  /* ---------- pointer controls (drag orbit, wheel zoom; optional pinch + double-tap reset) */
  function attachPointerControls({ pinch = false, doubleTapReset = false, onTap = null } = {}) {
    const pointers = new Map();
    let dragging = null, pinchD = 0, downAt = null, lastTap = 0;
    canvas.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
      flight = null;
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()];
        pinchD = Math.hypot(a.x - b.x, a.y - b.y);
        dragging = null;
      } else if (pointers.size === 1) {
        dragging = { x: e.clientX, y: e.clientY, t: performance.now() };
      }
      state.orbiting = true; view.vYaw = view.vPitch = 0;
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      canvas.classList.add('dragging'); touched();
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinchD > 0) view.dist = clampDist(view.dist * (pinchD / Math.max(1, d)));
        pinchD = d; touched();
        return;
      }
      if (!dragging) return;
      const dx = e.clientX - dragging.x, dy = e.clientY - dragging.y;
      dragging.x = e.clientX; dragging.y = e.clientY;
      const k = 180 / Math.max(400, window.innerHeight);
      view.vYaw = dx * k; view.vPitch = dy * k;
      view.yaw += view.vYaw; view.pitch = clampPitch(view.pitch + view.vPitch);
      touched();
    });
    const endDrag = (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pointers.size === 1) {               // pinch → one finger left: resume orbit from there, no jump
        const [p] = [...pointers.values()];
        dragging = { x: p.x, y: p.y }; view.vYaw = view.vPitch = 0; pinchD = 0;
        return;
      }
      if (pointers.size > 0) return;
      const now = performance.now();
      if (downAt && e.type === 'pointerup' && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < 6 && now - downAt.t < 300) {
        view.vYaw = view.vPitch = 0;
        if (doubleTapReset && now - lastTap < 320) { resetView(); lastTap = 0; }
        else { lastTap = now; onTap?.(e); }
      }
      dragging = null; state.orbiting = false; canvas.classList.remove('dragging'); touched();
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      flight = null;
      const amt = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      view.dist = clampDist(view.dist * Math.exp(amt * (e.ctrlKey ? 0.01 : 0.0015)));
      touched();
    }, { passive: false });
    if (doubleTapReset) canvas.addEventListener('dblclick', (e) => { e.preventDefault(); resetView(); touched(); });
  }

  /* ---------- hotspots & presets: points are in splat-local (file) coordinates */
  const tmpV = new pc.Vec3(), tmpW = new pc.Vec3(), tmpM = new pc.Mat4(), tmpQ = new pc.Quat(), tmpS = new pc.Vec3();

  function localToWorld(p, rot = null) {
    // world = pivotRot * orientRot * (p + offset)
    const o = offset.getLocalPosition();
    tmpV.set(p[0] + o.x, p[1] + o.y, p[2] + o.z);
    orient.getLocalRotation().transformVector(tmpV, tmpV);
    (rot || pivot.getLocalRotation()).transformVector(tmpV, tmpV);
    return tmpV;
  }

  // screen position (CSS px, relative to the canvas) + whether the point faces the camera
  function project(p, normal = null) {
    const w = localToWorld(p);
    const sx = w.x, sy = w.y, sz = w.z;
    camera.camera.worldToScreen(w, tmpW);
    let facing = true;
    if (normal) {
      tmpS.set(normal[0], normal[1], normal[2]);
      orient.getLocalRotation().transformVector(tmpS, tmpS);
      pivot.getLocalRotation().transformVector(tmpS, tmpS);
      const cp = camera.getPosition();
      facing = tmpS.x * (cp.x - sx) + tmpS.y * (cp.y - sy) + tmpS.z * (cp.z - sz) > 0;
    }
    return { x: tmpW.x, y: tmpW.y, behind: tmpW.z < 0, facing };
  }

  // fly to a camera preset: { yaw, pitch, roll?, zoom (× home distance), focus? [x,y,z] local point to centre }
  function flyTo(preset, { duration = 900 } = {}) {
    const to = {
      yaw: preset.yaw ?? 0, pitch: clampPitch(preset.pitch ?? 0), roll: preset.roll ?? 0,
      dist: clampDist(view.homeDist * (preset.zoom ?? 1)), panX: 0, panY: 0,
    };
    if (preset.focus) {
      const w = localToWorld(preset.focus, rotationFor(to.yaw, to.pitch, to.roll, tmpQ));
      to.panX = w.x * (preset.focusAmount ?? 1); to.panY = w.y * (preset.focusAmount ?? 1);
    }
    // shortest way round in yaw
    const from = { ...view };
    let dy = ((to.yaw - from.yaw) % 360 + 540) % 360 - 180;
    to.yaw = from.yaw + dy;
    view.vYaw = view.vPitch = 0;
    return new Promise((resolve) => {
      if (duration <= 0) { Object.assign(view, to); resolve(); return; }
      flight = { from, to, t0: performance.now(), dur: duration, done: resolve };
    });
  }

  // debug picking: nearest splat centre to a screen point (CSS px relative to the canvas)
  function pick(x, y, radius = 10) {
    if (!centers) return null;
    const n = centers.length / 3;
    const stride = Math.max(1, Math.floor(n / 150000));
    const wt = splat.getWorldTransform();
    const vp = new pc.Mat4().mul2(camera.camera.projectionMatrix, camera.camera.viewMatrix).mul(wt);
    const m = vp.data, W = canvas.clientWidth, H = canvas.clientHeight;
    let best = null, bestZ = Infinity;
    for (let i = 0; i < n; i += stride) {
      const px = centers[i * 3], py = centers[i * 3 + 1], pz = centers[i * 3 + 2];
      const cw = m[3] * px + m[7] * py + m[11] * pz + m[15];
      if (cw <= 0) continue;
      const sx = ((m[0] * px + m[4] * py + m[8] * pz + m[12]) / cw * 0.5 + 0.5) * W;
      const sy = (1 - ((m[1] * px + m[5] * py + m[9] * pz + m[13]) / cw * 0.5 + 0.5)) * H;
      if (Math.abs(sx - x) > radius || Math.abs(sy - y) > radius) continue;
      if (cw < bestZ) { bestZ = cw; best = [px, py, pz]; }
    }
    return best;
  }

  return {
    pc, app, camera, pivot, orient, offset, view, state, options: opt,
    get splat() { return splat; },
    load, frame, resetView, touched, applyView, attachPointerControls, flyTo, project, pick,
    clampPitch, clampDist,
    cycleOrientPreset() { presetIndex = (presetIndex + 1) % ORIENT_PRESETS.length; applyPreset(); },
    setAutoSpin(on) { state.autoSpin = on; if (on) state.lastInteract = -1e9; },
    toggleAutoSpin() { this.setAutoSpin(!state.autoSpin); return state.autoSpin; },
    set orbiting(v) { state.orbiting = v; },
    get orbiting() { return state.orbiting; },
    pose() { return { yaw: +view.yaw.toFixed(1), pitch: +view.pitch.toFixed(1), roll: +view.roll.toFixed(1), zoom: +(view.dist / view.homeDist).toFixed(3), pan: [+view.panX.toFixed(4), +view.panY.toFixed(4)] }; },
    // pause stops rendering and the per-frame update work; the loaded splat stays in GPU memory
    pause() { state.running = false; app.autoRender = false; app.timeScale = 0; },
    resume() { state.running = true; app.timeScale = 1; app.autoRender = true; app.renderNextFrame = true; touched(); },
    on(name, fn) { (listeners[name] ||= []).push(fn); return () => { listeners[name] = listeners[name].filter((f) => f !== fn); }; },
  };
}
