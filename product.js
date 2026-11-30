// Product page behaviour: gallery, sizes, buy box, exploded-view callouts, carousel, sticky bar.
// Inspect mode lives in inspect.js; PlayCanvas and the splat only load when Inspect is triggered.
import { HOTSPOTS, HOTSPOT_ORDER } from './hotspots.config.js';
import { initInspect } from './inspect.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];

/* ---------------------------------------------------------------- gallery */
const track = $('#gallery-track');
const slides = $$('.slide', track);
const thumbs = $('.gallery__thumbs');
const dots = $('.gallery__dots');
slides.forEach((slide, i) => {
  const img = $('img', slide);
  const b = document.createElement('button');
  b.className = 'thumb'; b.setAttribute('role', 'tab');
  b.setAttribute('aria-selected', i === 0 ? 'true' : 'false');
  b.setAttribute('aria-label', `Photo ${i + 1}: ${img.alt}`);
  b.tabIndex = i === 0 ? 0 : -1;
  b.innerHTML = `<img src="${img.getAttribute('src')}" alt="" width="120" height="120" loading="lazy">`;
  b.addEventListener('click', () => goTo(i));
  thumbs.appendChild(b);
  dots.appendChild(document.createElement('i'));
});
thumbs.addEventListener('keydown', (e) => {
  if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
  e.preventDefault();
  const i = wrapIndex(current + (e.key === 'ArrowRight' ? 1 : -1));
  goTo(i); thumbs.children[i].focus();
});
let current = 0;
const clampIndex = (i) => Math.max(0, Math.min(slides.length - 1, i));
const wrapIndex = (i) => (i + slides.length) % slides.length;   // carousel: last → first and back
function goTo(i) {
  track.scrollTo({ left: i * track.clientWidth, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  setCurrent(i);
}
function setCurrent(i) {
  current = i;
  [...thumbs.children].forEach((t, j) => { t.setAttribute('aria-selected', j === i ? 'true' : 'false'); t.tabIndex = j === i ? 0 : -1; });
  [...dots.children].forEach((d, j) => d.classList.toggle('on', j === i));
  $('#gallery-status').textContent = `Photo ${i + 1} of ${slides.length}`;
}
$$('.gallery__arrow').forEach((b) => b.addEventListener('click', () => goTo(wrapIndex(current + +b.dataset.dir))));
setCurrent(0);
track.addEventListener('scroll', () => {
  const i = clampIndex(Math.round(track.scrollLeft / Math.max(1, track.clientWidth)));
  if (i !== current) setCurrent(i);
}, { passive: true });
track.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight') { e.preventDefault(); goTo(wrapIndex(current + 1)); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); goTo(wrapIndex(current - 1)); }
});
window.addEventListener('resize', () => { track.scrollLeft = current * track.clientWidth; });

/* ---------------------------------------------------------------- colour swatches */
$$('input[name="colour"]').forEach((r) => r.addEventListener('change', () => {
  $('#colour-name').textContent = r.dataset.name;
  $('#style-code').textContent = r.value;
  $('#inspect-colour').textContent = r.dataset.name;
}));

/* ---------------------------------------------------------------- sizes */
const sizes = [];
for (let s = 7; s <= 13; s += 0.5) sizes.push(s);
sizes.push(14, 15);
const SOLD_OUT = new Set([8, 11.5, 15]);
const grid = $('#size-grid');
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
let selectedSize = null;
sizes.forEach((s) => {
  const b = document.createElement('button');
  b.className = 'size'; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', 'false');
  b.dataset.size = s;
  b.innerHTML = `M ${fmt(s)}<small>W ${fmt(s + 1.5)}</small>`;
  if (SOLD_OUT.has(s)) { b.disabled = true; b.setAttribute('aria-label', `M ${fmt(s)}, W ${fmt(s + 1.5)}, sold out`); }
  else b.setAttribute('aria-label', `M ${fmt(s)}, W ${fmt(s + 1.5)}`);
  b.addEventListener('click', () => selectSize(b));
  grid.appendChild(b);
});
const sizeButtons = () => $$('.size:not(:disabled)', grid);
sizeButtons().forEach((b, i) => { b.tabIndex = i === 0 ? 0 : -1; });
function selectSize(b) {
  $$('.size', grid).forEach((x) => { x.setAttribute('aria-checked', x === b ? 'true' : 'false'); });
  sizeButtons().forEach((x) => { x.tabIndex = x === b ? 0 : -1; });
  selectedSize = +b.dataset.size;
  $('#size-label').textContent = `Size: M ${fmt(selectedSize)} / W ${fmt(selectedSize + 1.5)}`;
  $('.sizes').classList.remove('invalid'); $('#size-error').hidden = true;
}
grid.addEventListener('keydown', (e) => {
  const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
  if (!(e.key in keys)) return;
  e.preventDefault();
  const list = sizeButtons(), i = list.indexOf(document.activeElement);
  const next = list[(i + keys[e.key] + list.length) % list.length];
  selectSize(next); next.focus();
});

/* ---------------------------------------------------------------- bag / favourite / read more */
function addToBag() {
  if (selectedSize == null) {
    $('.sizes').classList.add('invalid'); $('#size-error').hidden = false;
    $('.sizes').scrollIntoView({ behavior: 'smooth', block: 'center' });
    sizeButtons()[0]?.focus({ preventScroll: true });
    return;
  }
  const btn = $('#add-to-bag');
  btn.textContent = 'Added ✓';
  setTimeout(() => { btn.textContent = 'Add to Bag'; }, 1600);
}
$('#add-to-bag').addEventListener('click', addToBag);
$('#buybar-add').addEventListener('click', addToBag);
$('#fav').addEventListener('click', (e) => {
  const b = e.currentTarget, on = b.getAttribute('aria-pressed') !== 'true';
  b.setAttribute('aria-pressed', String(on));
  b.setAttribute('aria-label', on ? 'Remove from favourites' : 'Favourite');
});
$('#read-more').addEventListener('click', (e) => {
  const open = $('#desc').classList.toggle('open');
  e.currentTarget.setAttribute('aria-expanded', String(open));
  e.currentTarget.textContent = open ? 'Read less' : 'Read more';
});
$$('.topics button').forEach((b) => b.addEventListener('click', () => b.setAttribute('aria-pressed', String(b.getAttribute('aria-pressed') !== 'true'))));

/* ---------------------------------------------------------------- performance ratings (1–6) */
const RATINGS = [['Waterproofing', 6], ['Grip', 5], ['Warmth', 3], ['Comfort', 5], ['Durability', 5], ['Weight', 3]];
$('#rating-bars').innerHTML = RATINGS.map(([k, v]) =>
  `<div><dt>${k}</dt><dd class="bar6" role="img" aria-label="${k}: ${v} out of 6">${Array.from({ length: 6 }, (_, i) => `<i class="${i < v ? 'on' : ''}"></i>`).join('')}</dd><dd class="n">${v}/6</dd></div>`
).join('');

/* ---------------------------------------------------------------- exploded view callouts */
// x/y: label position, tx/ty: the point the leader line touches, both in % of the image
const CALLOUTS = {
  upper: { x: 16, y: 18, tx: 38, ty: 30, label: 'Full-grain leather upper' },
  membrane: { x: 84, y: 22, tx: 60, ty: 38, label: 'GORE-TEX membrane' },
  air: { x: 14, y: 80, tx: 36, ty: 66, label: 'Nike Air unit' },
  sole: { x: 84, y: 84, tx: 62, ty: 78, label: 'Vibram® outsole' },
};
const lines = $('.exploded__lines'), callouts = $('#callouts');
const AR = 56.25;   // viewBox height for 16:9
HOTSPOT_ORDER.forEach((id, i) => {
  const c = CALLOUTS[id];
  lines.insertAdjacentHTML('beforeend',
    `<line x1="${c.x}" y1="${c.y * AR / 100}" x2="${c.tx}" y2="${c.ty * AR / 100}"/><circle cx="${c.tx}" cy="${c.ty * AR / 100}" r=".45"/>`);
  const li = document.createElement('li');
  li.className = 'callout'; li.style.left = c.x + '%'; li.style.top = c.y + '%';
  li.innerHTML = `<button data-inspect="${id}" aria-haspopup="dialog" aria-controls="inspect" aria-label="${i + 1}. ${c.label}. Inspect in 3D"><b>${i + 1}</b><span>${c.label}</span></button>`;
  callouts.appendChild(li);
});
// mobile: the labels move into a legend under the image
const legend = document.createElement('ol');
legend.className = 'exploded__legend'; legend.setAttribute('aria-hidden', 'true');
legend.innerHTML = HOTSPOT_ORDER.map((id, i) => `<li><b>${i + 1}</b>${CALLOUTS[id].label}</li>`).join('');
$('.exploded__figure').after(legend);

/* ---------------------------------------------------------------- recommendations */
const RECS = [
  ['Nike Air Force 1 Mid \'07', 'Men\'s Shoes', 150], ['Nike ACG Moc', 'Men\'s Shoes', 120],
  ['Nike Air Force 1 \'07 WP', 'Men\'s Winterized Shoes', 175], ['Nike Manoa Leather', 'Men\'s Boots', 140],
  ['Nike Air Max Goadome', 'Men\'s Boots', 220], ['Nike ACG Therma-FIT Socks', 'Crew Socks', 32],
];
$('#recs-track').innerHTML = RECS.map(([n, s, p], i) =>
  `<li class="rec"><a href="#"><img src="public/images/rec-0${i + 1}.svg" alt="" width="600" height="600" loading="lazy"><div><h3>${n}</h3><p>${s}</p><p>$${p} CAD</p></div></a></li>`
).join('');
$$('.recs__nav button').forEach((b) => b.addEventListener('click', () => {
  const t = $('#recs-track');
  t.scrollBy({ left: +b.dataset.dir * t.clientWidth * 0.75, behavior: 'smooth' });
}));

/* ---------------------------------------------------------------- sticky mobile buy bar */
const buybar = $('#buybar');
// shown once the main Add to Bag has scrolled up out of view (a jump past it counts too)
let barShown = false, barTick = 0;
function updateBuybar() {
  barTick = 0;
  const show = $('#add-to-bag').getBoundingClientRect().bottom < 0;
  if (show === barShown) return;
  barShown = show;
  buybar.classList.toggle('show', show);
  buybar.setAttribute('aria-hidden', String(!show));
  $('#buybar-add').tabIndex = show ? 0 : -1;
}
window.addEventListener('scroll', () => { barTick ||= requestAnimationFrame(updateBuybar); }, { passive: true });
window.addEventListener('resize', updateBuybar);
updateBuybar();

/* ---------------------------------------------------------------- inspect mode */
initInspect({ hotspots: HOTSPOTS, order: HOTSPOT_ORDER });
