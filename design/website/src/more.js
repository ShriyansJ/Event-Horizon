/* The pictures beside "What else it does" */

/** Without this every line has its picture under it. Here they get a place beside the lines, which shows the one that is being read, and they can be opened large. */
export function startMore({ site, scroller, reduced }) {
  const part = site.querySelector('#more'), side = part.querySelector('.more-side'), list = part.querySelector('ul'), rows = [...list.children], links = rows.map(e => e.querySelector('.more-pic'));
  if (!links.every(Boolean)) return;
  const stage = document.createElement('a'), pictures = links.map(e => { const from = e.querySelector('img'), img = new Image(from.width, from.height); img.alt = from.alt; img.decoding = 'async'; stage.append(img); return img; });
  stage.className = 'more-stage';
  side.querySelector('h2').after(stage);
  part.classList.add('more-live');

  let on = -1, shown = -1, held = null, beside = null, near = false, asked = false;
  const load = i => { if (near && pictures[i] && !pictures[i].src) pictures[i].src = links[i].href; };
  const put = i => { if (on !== i || shown === i) return; pictures[shown]?.classList.remove('on'); pictures[i].classList.add('on'); shown = i; };
  function read(i) {
    if (i === on) return;
    rows[on]?.classList.remove('more-on'); rows[i].classList.add('more-on');
    on = i; stage.href = links[i].href;
    show();
  }
  /** The old picture stays until the new one is there. */
  function show() {
    if (!near) return;
    load(on); load(on + 1); load(on - 1);
    const i = on, img = pictures[i];
    if (img.complete && img.naturalWidth) put(i); else img.decode().catch(() => {}).then(() => put(i));
  }
  /** The line that is being read is the one at a third of the height. That place moves down on the way, so that the last line gets its turn before the picture leaves. */
  function sizes() {
    const H = scroller.clientHeight, top = parseFloat(getComputedStyle(side).top);
    return { top, from: H * .3, more: H * .44, way: Math.max(1, list.offsetHeight - side.offsetHeight), start: list.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - top };
  }
  function look() {
    asked = false;
    if (!beside) return;
    const { top, from, more, way, start } = sizes(), gone = scroller.scrollTop - start, at = from + more * Math.max(0, Math.min(1, gone / way)) - top + gone;
    read(held ?? Math.max(0, rows.findLastIndex(e => e.offsetTop - list.offsetTop <= at)));
  }
  function bring(i) {
    const { top, from, more, way, start } = sizes(), middle = rows[i].offsetTop - list.offsetTop + rows[i].offsetHeight / 2;
    scroller.scrollTo({ top: start + Math.max(0, Math.min(1, (top + middle - from) / (way + more))) * way, behavior: reduced ? 'auto' : 'smooth' });
  }
  const later = () => { if (!asked) { asked = true; requestAnimationFrame(look); } };
  const hold = i => { held = i; if (beside) read(i); }, free = () => { if (held !== null) { held = null; later(); } };

  /* scrolling decides, until a line is pointed at, reached with the keyboard, or clicked */
  scroller.addEventListener('scroll', later, { passive: true });
  for (const n of ['wheel', 'touchmove']) scroller.addEventListener(n, free, { passive: true });
  scroller.addEventListener('keydown', e => { if (!['Enter', ' ', 'Shift'].includes(e.key)) free(); });
  scroller.addEventListener('pointerdown', e => { if (e.target === scroller) free(); });
  list.addEventListener('pointerleave', free);
  rows.forEach((e, i) => {
    e.addEventListener('pointermove', v => { if (v.pointerType === 'mouse' && (v.movementX || v.movementY)) hold(i); });
    e.addEventListener('focusin', () => hold(i));
    e.addEventListener('focusout', free);
    e.addEventListener('click', () => { if (!beside) return; hold(i); bring(i); });
    links[i].addEventListener('click', v => { v.preventDefault(); open(i, links[i]); });
  });
  stage.addEventListener('click', v => { v.preventDefault(); open(on, stage); });

  /** Beside the picture a line is something to press. With its picture under it, it is only a heading. */
  function arrange() {
    const now = getComputedStyle(stage).display !== 'none';
    if (now === beside) { later(); return; }
    beside = now; held = null;
    for (const e of rows) { const h = e.querySelector('h3'), text = h.textContent; h.textContent = ''; if (now) { const b = document.createElement('button'); b.type = 'button'; b.textContent = text; h.append(b); } else h.textContent = text; }
    look();
  }
  new ResizeObserver(arrange).observe(site);
  // the pictures are fetched when the lines are about a screen away
  const watch = new IntersectionObserver(l => { if (!l.some(e => e.isIntersecting)) return; watch.disconnect(); near = true; if (beside) { look(); show(); } }, { root: scroller, rootMargin: '100% 0px' });
  watch.observe(part);
  arrange();

  /* ---------- one picture, large ---------- */

  const big = part.querySelector('.more-big'), view = big.querySelector('.more-view'), img = view.querySelector('img'), text = big.querySelector('p'), count = big.querySelector('span');
  let at = 0, from = null;
  function turn(i) {
    at = (i + rows.length) % rows.length;
    const small = links[at].querySelector('img'), name = document.createElement('b');
    img.width = small.width; img.height = small.height; img.alt = small.alt; img.src = links[at].href;
    name.textContent = rows[at].querySelector('h3').textContent;
    text.replaceChildren(name, rows[at].querySelector('p').textContent);
    count.textContent = `${at + 1} of ${rows.length}`;
    aside();
  }
  /** Where it is wider than the screen, it begins at the part that matters. */
  const aside = () => { view.scrollLeft = (view.scrollWidth - view.clientWidth) * links[at].dataset.at; };
  img.addEventListener('load', aside);
  function open(i, by) { from = by; big.showModal(); turn(i); }
  big.addEventListener('keydown', e => {
    e.stopPropagation();
    const by = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (by) { e.preventDefault(); turn(at + by); }
  });
  big.addEventListener('click', e => {
    e.stopPropagation();
    const b = e.target.closest('button');
    if (b?.dataset.by) turn(at + +b.dataset.by); else if (b || e.target === big || e.target === view) big.close();
  });
  big.addEventListener('close', () => { from?.focus({ preventScroll: true }); });
}
