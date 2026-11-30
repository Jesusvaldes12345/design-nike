// Landing page wiring: scroll → chapter progress → which layers are out and where the camera is.
//
//   scroll-scenes.js   one scene per chapter, each reporting 0..1 as it scrolls in
//   landing.config.js  per chapter: which parts move, how far, and the camera pose
//   explode-stage.js   PlayCanvas: the parts, damping, pointer parallax, projection for labels
//
// The take-apart runs on one number, `c` ("chapter position"): 0 at the hero, k when chapter k has fully
// arrived. Layer chapter k pulls its parts out as c goes k-1 → k; the last chapter puts them all back.
import { createScroller, clamp01, easeInOut } from './scroll-scenes.js';
import { CHAPTERS, LABELS, MANIFEST_URL } from './landing.config.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const wide = matchMedia('(min-width: 901px)');
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

const scroller = createScroller();
const stageEl = $('#stage');
const chapterEls = CHAPTERS.map((ch) => $(`[data-chapter="${ch.id}"]`));
const LAYER_CHAPTERS = CHAPTERS.map((ch, i) => ({ ...ch, i })).filter((ch) => ch.parts);
const REASSEMBLE = CHAPTERS.findIndex((ch) => ch.reassemble);

/* ---------------------------------------------------------------- chapter progress → c */
const prog = CHAPTERS.map(() => 0);
let c = 0;

/* ---------------------------------------------------------------- what the stage should show at c */
function layout(ch) {
  // where the shoe sits on screen (NDC) so it stays clear of the copy
  if (wide.matches) {
    if (ch.id === 'hero') return { shiftX: 0.3, shiftY: -0.16 };
    if (ch.id === 'overview') return { shiftX: 0.1, shiftY: 0 };
    if (ch.id === 'assemble') return { shiftX: 0, shiftY: 0.4 };
    return { shiftX: ch.side === 'left' ? 0.3 : ch.side === 'right' ? -0.3 : 0, shiftY: 0 };
  }
  if (ch.id === 'hero') return { shiftX: 0, shiftY: -0.32 };
  if (ch.id === 'overview') return { shiftX: -0.3, shiftY: 0.16 };
  if (ch.id === 'assemble') return { shiftX: 0, shiftY: 0.34 };
  return { shiftX: 0, shiftY: 0.24 };
}
const poseOf = (i) => ({ ...CHAPTERS[i].camera, ...layout(CHAPTERS[i]) });
const lerp = (a, b, t) => a + (b - a) * t;
function blendPose(a, b, t) {
  const out = {};
  for (const k of ['yaw', 'pitch', 'fit', 'shiftX', 'shiftY']) out[k] = lerp(a[k], b[k], t);
  out.target = a.target.map((v, j) => lerp(v, b.target[j], t));
  return out;
}

function targetAt(c) {
  const back = REASSEMBLE > 0 ? easeInOut(clamp01(c - (REASSEMBLE - 1))) : 0;
  const offsets = {};
  for (const ch of LAYER_CHAPTERS) {
    const a = easeInOut(clamp01(c - (ch.i - 1))) * (1 - back);
    for (const [id, v] of Object.entries(ch.parts)) offsets[id] = v.map((x) => x * a);
  }
  const i = Math.min(Math.floor(c), CHAPTERS.length - 2);
  const camera = blendPose(poseOf(i), poseOf(i + 1), easeInOut(clamp01(c - i)));
  return { offsets, camera };
}

/* ---------------------------------------------------------------- rail */
const rail = $('#rail');
rail.innerHTML = LAYER_CHAPTERS.map((ch, n) =>
  `<li><a href="#${ch.id}"><span>${String(n + 1).padStart(2, '0')} ${LABELS[ch.id] || ch.id}</span></a></li>`).join('');
const railLinks = $$('a', rail);

/* ---------------------------------------------------------------- overview labels */
const labelsEl = $('#stage-labels');
const labels = LAYER_CHAPTERS.map((ch) => {
  const part = Object.keys(ch.parts)[0] || ch.id;           // the upper has no moving part: label the upper itself
  const el = document.createElement('div');
  el.className = 'part-label';
  el.innerHTML = '<i></i><b></b><span></span>';
  el.querySelector('span').textContent = LABELS[ch.id] || ch.id;
  labelsEl.appendChild(el);
  return { part, el };
});

/* ---------------------------------------------------------------- update */
let stage = null;
function update() {
  c = prog.reduce((s, p, i) => (i ? s + p : s), 0);
  const last = LAYER_CHAPTERS[LAYER_CHAPTERS.length - 1].i;
  stageEl.style.setProperty('--rail', String(clamp01((c - 0.2) / 0.3) * (1 - clamp01((c - last - 0.2) / 0.3))));
  const ov = CHAPTERS.findIndex((ch) => ch.id === 'overview');
  stageEl.style.setProperty('--labels', String(clamp01((c - (ov - 0.45)) / 0.35) * (1 - clamp01((c - (ov + 0.2)) / 0.35))));
  const current = Math.round(c);
  railLinks.forEach((a, n) => {
    const ch = LAYER_CHAPTERS[n];
    a.style.setProperty('--fill', easeInOut(clamp01(c - (ch.i - 1))).toFixed(3));
    if (ch.i === current) a.setAttribute('aria-current', 'step'); else a.removeAttribute('aria-current');
  });
  stage?.setTarget(targetAt(c));
}
wide.addEventListener('change', update);

function placeLabels() {
  if (!stage || parseFloat(stageEl.style.getPropertyValue('--labels') || 0) <= 0) return;
  // dot on the part, label text in a column to the right, joined by a leader line;
  // labels are pushed apart vertically so they never overlap
  const w = stageEl.clientWidth;
  const col = wide.matches ? w * 0.8 : w - 16;
  const placed = labels.map((l) => ({ l, p: stage.project(l.part) })).filter((o) => o.p?.visible);
  placed.sort((a, b) => a.p.y - b.p.y);
  let lastY = -Infinity;
  for (const o of placed) { o.y = Math.max(o.p.y, lastY + 26); lastY = o.y; }
  for (const l of labels) l.el.classList.toggle('is-hidden', !placed.some((o) => o.l === l));
  for (const { l, p, y } of placed) {
    l.el.style.transform = `translate(${Math.round(col)}px, ${Math.round(y)}px)`;
    l.el.style.setProperty('--dx', `${Math.round(col - p.x)}px`);
    l.el.style.setProperty('--dy', `${Math.round(p.y - y)}px`);
  }
}

/* ---------------------------------------------------------------- chapter scenes (after everything update() uses) */
chapterEls.forEach((el, i) => {
  if (i === 0) {
    // hero copy lifts and fades as the first layer arrives
    scroller.add(el, { start: 'top 0%', end: 'bottom 35%', cssVar: '--out' });
    return;
  }
  scroller.add(el, { start: 'top 90%', end: 'top 20%', onUpdate: (p) => { prog[i] = p; update(); } });
  // copy reveal: in while the chapter is on screen
  scroller.add(el, { start: 'top 62%', end: 'bottom 38%', inClass: 'is-in', outAtEnd: true });
});

/* ---------------------------------------------------------------- stage */
async function startStage() {
  if (!document.documentElement.classList.contains('has-webgl2')) return;
  const bar = $('#stage-bar'), pct = $('#stage-pct');
  try {
    const { createExplodeStage } = await import('./explode-stage.js');
    stage = await createExplodeStage($('#stage-canvas'), {
      manifestUrl: MANIFEST_URL,
      reducedMotion: reduced.matches,
      onProgress: (f) => { bar.style.transform = `scaleX(${f})`; pct.textContent = `Loading the shoe ${Math.round(f * 100)}%`; },
    });
    if (new URLSearchParams(location.search).has('debug')) window.stage = stage;
    update();
    stage.jump();                                // start where the scroll already is, no fly-in
    stage.onFrame(placeLabels);
    stageEl.classList.add('is-ready');
    pct.textContent = 'Loaded';
    // only render while the take-apart is on screen
    new IntersectionObserver(([e]) => (e.isIntersecting ? stage.resume() : stage.pause()))
      .observe($('.explode'));
  } catch (err) {
    console.error('exploded view failed to load', err);
    stageEl.classList.add('is-failed');
  }
}
startStage();

/* ---------------------------------------------------------------- section reveals */
$$('.reveal').forEach((el) => scroller.add(el, { start: 'top 88%', end: 'top 60%', inClass: 'is-in', once: true }));

/* ---------------------------------------------------------------- local nav: border, dark over dark sections, current link */
const lnav = $('#lnav');
const darkEls = $$('.section--dark');
const navTargets = [['layers', $('.explode')], ...$$('[data-section]').map((el) => [el.dataset.section, el])];
const navLinks = $$('[data-nav]', lnav);
let navQueued = false;
function navUpdate() {
  navQueued = false;
  const h = lnav.offsetHeight;
  lnav.classList.toggle('is-scrolled', scrollY > 8);
  lnav.classList.toggle('is-dark', darkEls.some((el) => { const r = el.getBoundingClientRect(); return r.top <= h / 2 && r.bottom > h / 2; }));
  let cur = null;
  for (const [id, el] of navTargets) if (el.getBoundingClientRect().top <= h + innerHeight / 3) cur = id;
  navLinks.forEach((a) => { if (a.dataset.nav === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
}
addEventListener('scroll', () => { if (!navQueued) { navQueued = true; requestAnimationFrame(navUpdate); } }, { passive: true });
navUpdate();

/* ---------------------------------------------------------------- highlights gallery arrows */
const gallery = $('#gallery'), prev = $('#gallery-prev'), next = $('#gallery-next');
const tileStep = () => { const t = $('.tile', gallery); return t ? t.getBoundingClientRect().width + 16 : gallery.clientWidth; };
const behavior = () => (reduced.matches ? 'auto' : 'smooth');
prev.addEventListener('click', () => gallery.scrollBy({ left: -tileStep(), behavior: behavior() }));
next.addEventListener('click', () => gallery.scrollBy({ left: tileStep(), behavior: behavior() }));
function galleryEnds() {
  prev.disabled = gallery.scrollLeft < 4;
  next.disabled = gallery.scrollLeft > gallery.scrollWidth - gallery.clientWidth - 4;
}
gallery.addEventListener('scroll', galleryEnds, { passive: true });
addEventListener('resize', galleryEnds);
galleryEnds();
