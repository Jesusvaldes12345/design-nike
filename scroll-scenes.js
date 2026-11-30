// A small scroll timeline, in the spirit of apple.com's scroll groups: every scene is an element plus a
// start and end line, and gets a 0..1 progress as the page scrolls between them.
//
//   const scroller = createScroller();
//   scroller.add(el, { start: 'top 100%', end: 'top 40%', onUpdate: (p) => {}, cssVar: '--p', inClass: 'is-in' });
//
// Lines read like ScrollTrigger's: '<element edge> <viewport position>'. 'top 70%' means "when the
// element's top reaches 70% down the viewport". Edges: top | center | bottom, or a % of the element.
// One passive scroll listener and one rAF per frame for all scenes; layout is measured only on resize.

const EDGE = { top: 0, center: 0.5, bottom: 1 };

function parseLine(line) {
  const [edge, vp] = line.trim().split(/\s+/);
  const e = edge in EDGE ? EDGE[edge] : parseFloat(edge) / 100;
  const v = vp in EDGE ? EDGE[vp] : parseFloat(vp) / 100;
  return { e, v };
}

export function createScroller() {
  const scenes = [];
  let vh = window.innerHeight, queued = false;

  function measure() {
    vh = window.innerHeight;
    const y = window.scrollY;
    for (const s of scenes) {
      const r = s.el.getBoundingClientRect();
      const top = r.top + y, h = r.height;
      s.y0 = top + s.start.e * h - s.start.v * vh;
      s.y1 = top + s.end.e * h - s.end.v * vh;
      if (s.y1 <= s.y0) s.y1 = s.y0 + 1;
    }
  }

  function update() {
    queued = false;
    const y = window.scrollY;
    for (const s of scenes) {
      const p = Math.min(1, Math.max(0, (y - s.y0) / (s.y1 - s.y0)));
      if (p === s.p) continue;
      s.p = p;
      if (s.cssVar) s.el.style.setProperty(s.cssVar, p.toFixed(4));
      if (s.inClass) {
        const on = p > 0 && (p < 1 || !s.outAtEnd);
        if (on) s.el.classList.add(s.inClass);
        else if (!s.once) s.el.classList.remove(s.inClass);
      }
      s.onUpdate?.(p);
    }
  }

  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
  const refresh = () => { measure(); for (const s of scenes) s.p = -1; update(); };

  window.addEventListener('scroll', queue, { passive: true });
  window.addEventListener('resize', refresh);
  // fonts and late layout move things: re-measure when the document's height changes
  new ResizeObserver(refresh).observe(document.body);

  return {
    add(el, { start = 'top 100%', end = 'bottom 0%', onUpdate, cssVar, inClass, once = false, outAtEnd = false } = {}) {
      const s = { el, start: parseLine(start), end: parseLine(end), onUpdate, cssVar, inClass, once, outAtEnd, p: -1 };
      scenes.push(s);
      measure(); update();
      return s;
    },
    refresh,
  };
}

export const clamp01 = (v) => Math.min(1, Math.max(0, v));
export const easeInOut = (t) => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
