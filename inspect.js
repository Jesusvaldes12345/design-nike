// Inspect mode: a full-screen dialog that hosts handheld.html, the webcam + hand-gesture splat
// viewer, unchanged, in an iframe. Hotspot dots, chips and tooltips are layered on top and
// drive the embedded viewer through the window.handheld hook.
// - Nothing 3D loads with the page. Hover/focus/touchstart on a [data-inspect] trigger warms the
//   HTTP cache (PlayCanvas + the splat); opening the dialog loads handheld.html.
// - The webcam only runs while the dialog is open. Closing stops the camera and rendering; the
//   splat stays loaded, so reopening is instant.
// - #inspect and #inspect=<hotspot id> open it (shareable; the back button closes it).
import { SPLAT_URL } from './hotspots.config.js';

const $ = (s, el = document) => el.querySelector(s);
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const DEBUG = new URLSearchParams(location.search).has('debug');
const HASH_RE = /^#inspect(?:=([\w-]+))?$/;
const VIEWER_PAGE = 'handheld.html';
const PLAYCANVAS_URL = 'https://cdn.jsdelivr.net/npm/playcanvas@2.22.0/build/playcanvas.mjs';

export function initInspect({ hotspots, order }) {
  if (!document.documentElement.classList.contains('has-webgl2')) return;   // triggers are hidden by CSS

  const dialog = $('#inspect'), panel = $('.inspect__panel', dialog);
  const frame = $('#inspect-frame'), closeBtn = $('#inspect-close');
  const dotsEl = $('#inspect-dots'), tip = $('#inspect-tip'), chipsEl = $('#inspect-chips');
  const loading = $('#inspect-loading'), pctEl = $('#inspect-pct'), debugEl = $('#inspect-debug');
  const vpMeta = $('#vp'), vpOriginal = vpMeta.content;
  const defaultTrigger = $('.inspect-pill');

  let hh = null, viewer = null, viewerReady = null;     // hh = the iframe's window.handheld
  let isOpen = false, pushed = false, lastTrigger = null, activeId = null, closeTimer = 0;

  /* ---------- prefetch on intent: fill the HTTP cache that handheld.html will read from */
  let prefetchPromise = null, progress = 0;
  const progressListeners = new Set();
  function prefetch() {
    if (prefetchPromise) return prefetchPromise;
    fetch(PLAYCANVAS_URL, { mode: 'cors' }).catch(() => {});
    prefetchPromise = (async () => {
      const res = await fetch(SPLAT_URL);
      if (!res.ok) throw new Error(`${SPLAT_URL}: ${res.status}`);
      const total = +res.headers.get('content-length') || 0;
      const reader = res.body?.getReader();
      if (!reader) { await res.arrayBuffer(); progress = 1; return; }
      let loaded = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        progress = total ? loaded / total : 0;
        progressListeners.forEach((fn) => fn(progress));
      }
      progress = 1; progressListeners.forEach((fn) => fn(1));
    })();
    prefetchPromise.catch((err) => { prefetchPromise = null; console.warn(err); });
    return prefetchPromise;
  }
  const isTrigger = (t) => t instanceof Element && t.closest('[data-inspect]');
  document.addEventListener('pointerover', (e) => { if (isTrigger(e.target)) prefetch(); });
  document.addEventListener('focusin', (e) => { if (isTrigger(e.target)) prefetch(); });
  document.addEventListener('touchstart', (e) => { if (isTrigger(e.target)) prefetch(); }, { passive: true });

  /* ---------- triggers */
  document.addEventListener('click', (e) => {
    const t = isTrigger(e.target);
    if (!t) return;
    e.preventDefault();
    const id = t.dataset.inspect && hotspots[t.dataset.inspect] ? t.dataset.inspect : null;
    history.pushState({ inspect: true }, '', '#inspect' + (id ? '=' + id : ''));
    pushed = true;
    open({ id, trigger: t });
  });

  /* ---------- chips + 3D dots */
  const chips = {}, dots = {};
  order.forEach((id, i) => {
    const h = hotspots[id];
    const chip = document.createElement('button');
    chip.type = 'button'; chip.setAttribute('aria-pressed', 'false');
    chip.innerHTML = `<b>${i + 1}</b>${h.chip}`;
    chip.addEventListener('click', () => focusHotspot(id, { updateHash: true }));
    chipsEl.appendChild(chip); chips[id] = chip;

    const dot = document.createElement('button');
    dot.type = 'button'; dot.className = 'hs-dot is-hidden'; dot.textContent = i + 1;
    dot.setAttribute('aria-label', `${i + 1}. ${h.label}`);
    dot.setAttribute('aria-expanded', 'false'); dot.setAttribute('aria-controls', 'inspect-tip');
    dot.tabIndex = -1;   // keyboard users get the chips, which do the same thing
    dot.addEventListener('click', (e) => { e.stopPropagation(); focusHotspot(id, { updateHash: true }); });
    dotsEl.appendChild(dot); dots[id] = dot;
  });

  function setActive(id) {
    activeId = id;
    // hold the idle spin while a tooltip is open so it doesn't drift off its dot
    viewer?.setAutoSpin(!id);
    for (const k of order) {
      chips[k].setAttribute('aria-pressed', String(k === id));
      dots[k].setAttribute('aria-expanded', String(k === id));
    }
    if (id) {
      const h = hotspots[id];
      tip.innerHTML = `<strong>${h.label}</strong>${h.text}`;
      tip.hidden = false;
      requestAnimationFrame(() => tip.classList.add('show'));
    } else {
      tip.classList.remove('show');
      tip.hidden = true;
    }
  }

  async function focusHotspot(id, { updateHash = false } = {}) {
    const h = hotspots[id];
    if (!h) return;
    if (updateHash) history.replaceState(history.state, '', '#inspect=' + id);
    setActive(id);
    await viewerReady;
    if (!viewer) return;
    if (activeId !== id) setActive(id);     // the initial auto-frame resets the selection
    // portrait screens: the home distance already fits the shoe's width, so pull presets back a bit
    const narrow = frame.clientWidth < frame.clientHeight;
    const zoom = narrow ? Math.min(1, h.camera.zoom + 0.3) : h.camera.zoom;
    viewer.flyTo({ ...h.camera, zoom, focus: h.position }, { duration: reducedMotion() ? 0 : 900 });
  }

  /* ---------- the embedded handheld viewer */
  function ensureViewer() {
    if (viewerReady) {
      viewer?.resume();
      hh?.startCamera();
      return viewerReady;
    }
    const onProgress = (f) => { pctEl.textContent = Math.round(f * 100); };
    progressListeners.add(onProgress); onProgress(progress);
    viewerReady = new Promise((resolve, reject) => {
      frame.addEventListener('load', () => {
        const w = frame.contentWindow;
        let tries = 0;
        const attach = () => {
          if (!w.handheld) { if (++tries > 400) reject(new Error('handheld.html did not start')); else setTimeout(attach, 50); return; }
          hh = w.handheld; viewer = hh.viewer;
          hookFrame(w);
          viewer.on('frame', placeDots);
          viewer.on('reset', () => setActive(null));
          const ready = () => {
            progressListeners.delete(onProgress);
            loading.classList.add('done');
            if (!isOpen) { viewer.pause(); hh.stopCamera(); }
            resolve();
          };
          if (viewer.state.loaded) ready(); else viewer.on('load', ready);
        };
        attach();
      }, { once: true });
      frame.src = VIEWER_PAGE;
    });
    viewerReady.catch((err) => {
      console.error(err);
      loading.querySelector('p').textContent = 'Couldn’t load the 3D view.';
      viewerReady = null;
    });
    return viewerReady;
  }

  // keys and taps that land inside the iframe
  function hookFrame(w) {
    // no webcam (denied / none): handheld's backdrop is plain black, which swallows a black shoe.
    // Give it a light backdrop instead; the orange colour layer still tints it.
    const cam = w.document.getElementById('cam');
    const checkCam = () => {
      const live = !!cam.srcObject && cam.readyState >= 2;
      w.document.documentElement.style.background = w.document.body.style.background = live ? '' : '#F0F0F0';
      dialog.classList.toggle('no-cam', !live);       // dark header text on the light backdrop
    };
    setTimeout(checkCam, 2500);
    cam.addEventListener('playing', checkCam);
    cam.addEventListener('emptied', () => setTimeout(checkCam, 2500));
    w.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); requestClose(); }
      if (DEBUG && (e.key === 'p' || e.key === 'P')) console.log('[inspect debug] pose', JSON.stringify(viewer.pose()));
    });
    const gl = w.document.getElementById('gl');
    let down = null;
    gl.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    gl.addEventListener('pointerup', (e) => {
      if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6 || performance.now() - down.t > 300) return;
      onTap(e);
    });
  }

  function placeDots() {
    if (!viewer?.state.loaded || !isOpen) return;
    const W = frame.clientWidth, H = frame.clientHeight;
    for (const id of order) {
      const h = hotspots[id], dot = dots[id];
      const p = viewer.project(h.position, h.normal);
      const visible = p.facing && !p.behind && p.x > 0 && p.y > 0 && p.x < W && p.y < H;
      dot.classList.toggle('is-hidden', !visible);
      dot.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
      if (id === activeId) {
        const tw = tip.offsetWidth, th = tip.offsetHeight;
        let tx = p.x + 24, ty = p.y - th - 16;
        if (tx + tw > W - 12) tx = p.x - tw - 24;
        tx = Math.max(12, Math.min(W - tw - 12, tx));
        ty = Math.max(110, Math.min(H - th - 160, ty));
        tip.style.setProperty('--tx', tx.toFixed(1) + 'px');
        tip.style.setProperty('--ty', ty.toFixed(1) + 'px');
        tip.style.opacity = visible ? '' : '0';
      }
    }
  }

  function onTap(e) {
    if (DEBUG) {
      const pos = viewer.pick(e.clientX, e.clientY);     // iframe coordinates = canvas coordinates
      const out = { position: pos && pos.map((v) => +v.toFixed(4)), camera: viewer.pose() };
      console.log('[inspect debug]', JSON.stringify(out));
      debugEl.hidden = false;
      debugEl.innerHTML = '';
      const pre = document.createElement('div');
      pre.textContent = `position: ${JSON.stringify(out.position)}\ncamera:   ${JSON.stringify(out.camera)}`;
      const copy = document.createElement('button');
      copy.type = 'button'; copy.textContent = 'Copy JSON';
      copy.addEventListener('click', () => navigator.clipboard?.writeText(JSON.stringify(out)));
      debugEl.append(pre, copy);
      return;
    }
    setActive(null);
  }
  if (DEBUG) {
    debugEl.hidden = false;
    debugEl.textContent = 'debug: click the shoe to log a 3D position + camera pose (also in the console). Press P to log the pose.';
  }

  /* ---------- open / close */
  function open({ id = null, trigger = null } = {}) {
    if (isOpen) { if (id) focusHotspot(id); return; }
    isOpen = true;
    clearTimeout(closeTimer);
    lastTrigger = trigger || defaultTrigger;

    // scale up from the trigger's position
    const r = (trigger && trigger.getClientRects().length ? trigger : defaultTrigger).getBoundingClientRect();
    panel.style.setProperty('--ox', `${r.left + r.width / 2}px`);
    panel.style.setProperty('--oy', `${r.top + r.height / 2}px`);

    dialog.hidden = false;
    lockPage(true);
    panel.getBoundingClientRect();         // commit the start state before transitioning
    dialog.classList.add('is-open');
    closeBtn.focus({ preventScroll: true });

    // download now (no-op if a hover already prefetched); load the viewer after the open
    // transition, because decoding the splat blocks the main thread and would stall it
    prefetch();
    setTimeout(() => {
      if (!isOpen) return;
      ensureViewer().then(() => {
        if (!isOpen) return;
        if (id) focusHotspot(id);
      }, () => {});
    }, reducedMotion() ? 0 : 270);
    if (id) setActive(id); else setActive(null);
  }

  function close() {
    if (!isOpen) return;
    isOpen = false;
    dialog.classList.remove('is-open');
    setActive(null);
    hh?.stopCamera();                       // webcam off as soon as the user leaves
    const finish = () => {
      if (isOpen) return;
      dialog.hidden = true;
      viewer?.pause();
      lockPage(false);
      (lastTrigger && lastTrigger.isConnected && lastTrigger.getClientRects().length ? lastTrigger : defaultTrigger)?.focus({ preventScroll: true });
    };
    closeTimer = setTimeout(finish, reducedMotion() ? 160 : 270);
  }

  // user-initiated close: unwind the history entry we pushed so Back doesn't reopen it
  function requestClose() {
    if (pushed) { history.back(); return; }   // popstate → sync() → close()
    history.replaceState(null, '', location.pathname + location.search);
    close();
  }
  closeBtn.addEventListener('click', requestClose);

  function sync() {
    const m = HASH_RE.exec(location.hash);
    if (m && !isOpen) { pushed = false; open({ id: hotspots[m[1]] ? m[1] : null }); }
    else if (m && isOpen && m[1] && m[1] !== activeId) focusHotspot(m[1]);
    else if (!m && isOpen) { pushed = false; close(); }
  }
  window.addEventListener('popstate', sync);
  window.addEventListener('hashchange', sync);

  /* ---------- page lock, pinch zoom, focus trap, keys */
  function lockPage(on) {
    const de = document.documentElement;
    // everything outside the dialog is inert while it's open (backs up aria-modal + the focus trap)
    for (const el of document.body.children) if (el !== dialog && el.tagName !== 'SCRIPT') el.inert = on;
    if (on) {
      const sw = window.innerWidth - de.clientWidth;
      de.style.overflow = 'hidden';
      document.body.style.paddingRight = sw ? sw + 'px' : '';
      vpMeta.content = 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover';
    } else {
      de.style.overflow = '';
      document.body.style.paddingRight = '';
      vpMeta.content = vpOriginal;
    }
  }
  // Safari ignores user-scalable=no: swallow its page-zoom gesture while the dialog is open
  document.addEventListener('gesturestart', (e) => { if (isOpen) e.preventDefault(); });

  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); requestClose(); return; }
    if (e.key !== 'Tab') return;
    const f = [...dialog.querySelectorAll('button, [href], iframe, [tabindex]:not([tabindex="-1"])')]
      .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length && !el.closest('[hidden]'));
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });

  /* ---------- deep link on load */
  if (HASH_RE.test(location.hash)) sync();
}
